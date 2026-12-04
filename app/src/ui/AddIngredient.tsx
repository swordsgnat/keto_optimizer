/**
 * The "Add an ingredient" sheet, with a tab for each way to find a food:
 *   - Barcode, scanned with the camera or typed: a product the user saved for the barcode comes
 *     first, then USDA's data (asking which product, when digits were left out), then Open Food
 *     Facts. A USDA product can be compared with Open Food Facts, and any product edited to
 *     match the package, which opens the label tab with its values filled in.
 *   - Search foods: foods without a barcode, from USDA, with their household portions.
 *   - From a label: values typed from a nutrition label, saved for the barcode if there is one.
 * Each turns what it found into an Ingredient (sources.ts) for the meal.
 */

import { useDeferredValue, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { asPrinted, barcodeKeys, labelCarbsOf, offCode, typedCandidates } from "../barcodes";
import { compareWithOff } from "../compare";
import { searchFoods, type BarcodeProduct, type GenericFood, type Per100 } from "../foodData";
import { displayName, formatAmount, formatDate, formatGrams, formatKcal, formatRatio } from "../format";
import { householdAmount } from "../household";
import { EMPTY_LABEL, labelFormFrom, readLabel, type LabelField, type LabelForm } from "../labelEntry";
import { foodRatio, type Ingredient } from "../meal";
import { findMyProduct, saveMyProduct, type MyProduct } from "../myProducts";
import type { Basis, LabelCarbs, Nutrient } from "../nutrition";
import { fetchOffProduct, offPer100, type OffProduct } from "../openFoodFacts";
import { CAMERA_MESSAGES, cameraError, cameraProblem, CameraScanner } from "../scanner";
import {
  describeSource, factsLine, fiberAddedNote, fromBarcodeProduct, fromGenericFood, fromLabel, fromMyProduct, fromOffProduct,
  joinWords, lookUpBarcode, productNotes, type BarcodeLookup,
} from "../sources";
import { focusLost, useFocusIfLost, useGenericFoods, type FoodDataState } from "./hooks";
import { NumberField } from "./NumberField";

type Tab = "barcode" | "search" | "label";

const OFFLINE = "you're offline, and this barcode's product data isn't on this device yet. Try again online, or enter it "
  + "from the label. (To look up any barcode offline, download all products in Goals while you're online.)";

/** Said for any failure but being offline, in place of the technical details (which go to the console). */
const TECHNICAL = "there was a technical error. Try again, or enter it from the label.";

/** Whether something failed for being offline; any other failure's details go to the console. */
function wasOffline(error: unknown): boolean {
  if (!navigator.onLine) return true;
  console.error(error);
  return false;
}

/** "Couldn't reach Open Food Facts", saying so when it's for being offline. */
const offFailure = (offline: boolean) => `Couldn't reach Open Food Facts${offline ? ": you're offline" : ""}.`;

const TABS: [Tab, string][] = [
  ["barcode", "Barcode"],
  ["search", "Search foods"],
  ["label", "From a label"],
];

interface Props {
  food: FoodDataState;
  netCarbs: boolean;
  onAdd: (ingredient: Ingredient) => void;
  onClose: () => void;
}

/** The "Add an ingredient" sheet: by barcode, by searching generic foods, or from a label. */
export function AddIngredient({ food, netCarbs, onAdd, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<Tab>("barcode");
  const [label, setLabel] = useState<{ form: LabelForm; key: string | null; edit: number }>(
    { form: EMPTY_LABEL, key: null, edit: 0 },
  );

  useEffect(() => {
    const element = dialog.current;
    if (element !== null && !element.open) element.showModal();
  }, []);

  const closing = useRef(false);
  /**
   * Closes the sheet as the browser does on Escape, which puts the focus back where it was (Add
   * an ingredient), and tells the page at once: the dialog's close event comes later, and the
   * sheet could be opened again before it.
   */
  const close = () => {
    closing.current = true;
    dialog.current?.close();
    onClose();
  };
  const add = (ingredient: Ingredient) => {
    onAdd(ingredient);
    close();
  };
  const enterLabel = (form: LabelForm, key: string | null) => {
    setLabel((current) => ({ form, key, edit: current.edit + 1 }));
    setTab("label");
  };
  const moveTab = (event: KeyboardEvent<HTMLButtonElement>) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (step === undefined) return;
    const index = (TABS.findIndex(([id]) => id === tab) + step + TABS.length) % TABS.length;
    setTab(TABS[index][0]);
    document.getElementById(`tab-${TABS[index][0]}`)?.focus();
  };

  return (
    <dialog
      ref={dialog}
      className="sheet"
      aria-labelledby="add-title"
      onCancel={close}   // Escape (or Back on Android)
      onClose={() => closing.current || onClose()}   // closed some other way
    >
      <div className="sheet-head">
        <h2 id="add-title">Add an ingredient</h2>
        <button type="button" className="close" aria-label="Close" onClick={close}>
          <svg viewBox="0 0 14 14" width="14" height="14" aria-hidden="true">
            <path d="M2 2 12 12M12 2 2 12" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
          </svg>
        </button>
      </div>
      <div role="tablist" aria-label="How to find it" className="tabs">
        {TABS.map(([id, text]) => (
          <button
            type="button"
            role="tab"
            key={id}
            id={`tab-${id}`}
            aria-selected={tab === id}
            aria-controls={`panel-${id}`}
            tabIndex={tab === id ? 0 : -1}
            onClick={() => setTab(id)}
            onKeyDown={moveTab}
          >
            {text}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="tab-panel">
        {food.error !== null && tab !== "label" ? (
          <p className="error">The food data couldn't load ({food.error}). You can still enter values from a label.</p>
        ) : tab === "barcode" ? (
          <BarcodeTab food={food} netCarbs={netCarbs} onAdd={add} onEnterLabel={enterLabel} />
        ) : tab === "search" ? (
          <SearchTab food={food} netCarbs={netCarbs} onAdd={add} />
        ) : (
          <LabelTab key={label.edit} initial={label.form} barcodeKey={label.key} onAdd={add} />
        )}
      </div>
    </dialog>
  );
}

/**
 * A product card's name. It takes the focus when the card replaced the control that had it (a
 * guess or a search result picked, the camera's picture closed on finding a barcode).
 */
function CardTitle({ children }: { children: ReactNode }) {
  const ref = useFocusIfLost<HTMLHeadingElement>();
  return (
    <h3 ref={ref} tabIndex={-1}>
      {children}
    </h3>
  );
}

// ----------------------------------------------------------------------------- barcode

/** The likeliest full barcode when digits were missing (see sources.lookUpBarcode). */
type Guessed = { code: string; added: string } | null;

/** What the barcode tab shows: a lookup under way, or what it found and where. */
type BarcodeState =
  | { kind: "idle" }
  | { kind: "looking" }
  | { kind: "error"; offline: boolean }
  | { kind: "mine"; key: string; product: MyProduct }
  | { kind: "usda"; key: string; product: BarcodeProduct; added: string | null }
  | Exclude<BarcodeLookup, { kind: "found" | "missing" }>
  // Not in USDA's data, so looked up on Open Food Facts at once (the privacy note says so).
  | { kind: "off-looking"; key: string; guessed: Guessed }
  | { kind: "off"; key: string; product: OffProduct; guessed: Guessed }
  | { kind: "off-missing"; key: string; guessed: Guessed }
  | { kind: "off-error"; key: string; guessed: Guessed; offline: boolean };

/** A key as the package prints it: 12 digits for a UPC-A, 13 for an EAN-13, 8 for an EAN-8. */
function printed(key: string): string {
  return asPrinted(offCode(key));
}

/** Looks up a barcode, scanned or typed, and shows the product found, or what to do instead. */
function BarcodeTab({ food, netCarbs, onAdd, onEnterLabel }: {
  food: FoodDataState;
  netCarbs: boolean;
  onAdd: (ingredient: Ingredient) => void;
  onEnterLabel: (form: LabelForm, key: string | null) => void;
}) {
  const [digits, setDigits] = useState("");
  const [state, setState] = useState<BarcodeState>({ kind: "idle" });
  const [camera, setCamera] = useState(false);
  const asked = useRef(0);

  /** Starts a lookup; one started after it replaces what it would show. */
  const begin = () => {
    const ask = ++asked.current;
    return (next: BarcodeState) => {
      if (ask === asked.current) setState(next);
    };
  };

  // The user's own product for the barcode first (under any reading of what was typed), then USDA's.
  const lookUpCode = async (code: string) => {
    if (food.data === null || code.trim() === "") return;
    const show = begin();
    const keys = [...barcodeKeys(code), ...typedCandidates(code).flatMap(barcodeKeys)];
    const mine = findMyProduct(localStorage, keys);
    if (mine !== null) {
      show({ kind: "mine", key: mine[0], product: mine[1] });
      return;
    }
    show({ kind: "looking" });
    try {
      const found = await lookUpBarcode(food.data, code);
      if (found.kind === "missing") await askOpenFoodFacts(found.key, found.guessed, show);
      else show(found.kind === "found" ? { kind: "usda", key: found.key, product: found.product, added: null } : found);
    } catch (error) {
      show({ kind: "error", offline: wasOffline(error) });
    }
  };
  const lookUp = (event: FormEvent) => {
    event.preventDefault();
    setCamera(false);
    void lookUpCode(digits);
  };
  const scanned = (code: string) => {
    setCamera(false);
    setDigits(code);
    void lookUpCode(code);
  };

  /** For a barcode that isn't in USDA's data. */
  const askOpenFoodFacts = async (key: string, guessed: Guessed, show: (next: BarcodeState) => void) => {
    show({ kind: "off-looking", key, guessed });
    try {
      const product = await fetchOffProduct(key);
      show(product === null ? { kind: "off-missing", key, guessed } : { kind: "off", key, product, guessed });
    } catch (error) {
      show({ kind: "off-error", key, guessed, offline: wasOffline(error) });
    }
  };
  /** What USDA's data said, before what Open Food Facts says. */
  const notInUsda = (key: string, guessed: Guessed) => guessed === null
    ? `${printed(key)} isn't in the USDA data.`
    : `That isn't in the USDA data. It's probably missing ${guessed.added}, so the full barcode is most likely ${guessed.code}.`;

  // A new product's label most likely counts carbohydrate as labels where its barcode is from do.
  const fromScratch = (key: string | null) =>
    onEnterLabel({ ...EMPTY_LABEL, labelCarbs: key === null ? "total" : labelCarbsOf(key) }, key);

  return (
    <div className="barcode-tab">
      {camera ? (
        <CameraView onCode={scanned} onClose={() => setCamera(false)} />
      ) : (
        <button
          type="button"
          className="primary wide"
          disabled={food.data === null}
          onClick={() => {
            asked.current++;   // drop any lookup still running
            setState({ kind: "idle" });
            setCamera(true);
          }}
        >
          Scan with the camera
        </button>
      )}
      <form onSubmit={lookUp} className="inline-form">
        <label htmlFor="barcode-digits">Or type the barcode digits</label>
        <div className="row">
          <input
            id="barcode-digits"
            inputMode="numeric"
            autoComplete="off"
            value={digits}
            onChange={(event) => setDigits(event.target.value)}
            aria-describedby="barcode-help"
          />
          <button type="submit" className="secondary" disabled={food.data === null || digits.trim() === ""}>
            Look up
          </button>
        </div>
        <p id="barcode-help" className="muted">
          All the digits under the bars, including the small ones at each end.
        </p>
      </form>
      <div aria-live="polite">
        {food.data === null && <p className="busy">Loading the food data…</p>}
        {state.kind === "looking" && <p className="busy">Looking it up…</p>}
        {state.kind === "error" && (
          <div>
            <p className="error">The lookup didn't work: {state.offline ? OFFLINE : TECHNICAL}</p>
            <button type="button" className="secondary" onClick={() => fromScratch(null)}>
              Enter from the label
            </button>
          </div>
        )}
        {state.kind === "invalid" && (
          <p className="error">
            That isn't a valid barcode. Check the digits, including the small ones printed at the start and end.
          </p>
        )}
        {state.kind === "mine" && (
          <MyProductCard
            code={state.key}
            product={state.product}
            netCarbs={netCarbs}
            onAdd={() => onAdd(fromMyProduct(state.key, state.product))}
            onEdit={() => onEnterLabel(labelFormFrom(state.product.name, state.product.brand, state.product.per100,
                                                     state.product.basis, state.product.serving,
                                                     state.product.labelCarbs ?? "total"), state.key)}
          />
        )}
        {state.kind === "usda" && (
          <UsdaCard
            key={state.key}
            code={state.key}
            product={state.product}
            netCarbs={netCarbs}
            food={food}
            onAdd={() => onAdd(fromBarcodeProduct(state.key, state.product))}
            onEdit={() => onEnterLabel(usdaLabelForm(state.product), state.key)}
            onAddOff={(off, basis) => onAdd(fromOffProduct(state.key, off, basis))}
            onEditOff={(off, basis) => onEnterLabel(offLabelForm(off, basis), state.key)}
          />
        )}
        {state.kind === "guesses" && (
          <div>
            <p>
              {state.guesses.length === 1 ? "This product matches" : "These products match"} with digits added. Is it{" "}
              {state.guesses.length === 1 ? "this one" : "one of these"}?
            </p>
            <ul className="plain">
              {state.guesses.map((guess) => (
                <li key={guess.key}>
                  <button
                    type="button"
                    className="choice-button"
                    onClick={() => setState({ kind: "usda", key: guess.key, product: guess.product, added: guess.added })}
                  >
                    <strong>{displayName(guess.product.name)}</strong>
                    {guess.product.brand !== null && <span> · {displayName(guess.product.brand)}</span>}
                    <span className="muted"> · barcode {guess.code} ({guess.added} added)</span>
                  </button>
                </li>
              ))}
            </ul>
            <p className="muted">If none of these is it, check the digits on the package.</p>
          </div>
        )}
        {state.kind === "off-looking" && (
          <div>
            <p>{notInUsda(state.key, state.guessed)}</p>
            <p className="busy">Asking Open Food Facts, a free, open database of food products…</p>
          </div>
        )}
        {state.kind === "off-missing" && (
          <div>
            <p>
              {notInUsda(state.key, state.guessed)} Open Food Facts doesn't have it either.{" "}
              {state.guessed === null ? "Enter its values from the label." : "Check the digits on the package, or enter its values from the label."}
            </p>
            <button type="button" className="primary" onClick={() => fromScratch(state.key)}>
              Enter from the label
            </button>
          </div>
        )}
        {state.kind === "off-error" && (
          <div>
            <p>{notInUsda(state.key, state.guessed)}</p>
            <p className="error">{offFailure(state.offline)}</p>
            <div className="actions">
              <button type="button" className="secondary" onClick={() => askOpenFoodFacts(state.key, state.guessed, begin())}>
                Try again
              </button>
              <button type="button" className="secondary" onClick={() => fromScratch(state.key)}>
                Enter from the label
              </button>
            </div>
          </div>
        )}
        {state.kind === "off" && (
          <p>{notInUsda(state.key, state.guessed)} Open Food Facts has {state.guessed === null ? "it" : "this product for it"}:</p>
        )}
        {state.kind === "off" && (
          <OffCard
            code={state.key}
            product={state.product}
            netCarbs={netCarbs}
            onAdd={(basis) => onAdd(fromOffProduct(state.key, state.product, basis))}
            onEdit={(basis) => onEnterLabel(offLabelForm(state.product, basis), state.key)}
          />
        )}
      </div>
    </div>
  );
}

/** The camera's picture with a box to aim at; calls onCode with the first barcode it confirms. */
function CameraView({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const scanner = useRef<CameraScanner | null>(null);
  const found = useRef(onCode);
  const [message, setMessage] = useState("Starting the camera…");
  const [problem, setProblem] = useState(false);
  const [light, setLight] = useState<boolean | null>(null);   // null: the camera has no light
  const stop = useFocusIfLost<HTMLButtonElement>();

  useEffect(() => {
    found.current = onCode;
  });

  useEffect(() => {
    const blocked = cameraProblem();
    if (blocked !== null || video.current === null) {
      setMessage(CAMERA_MESSAGES[blocked ?? "failed"]);
      setProblem(true);
      return;
    }
    const reader = new CameraScanner(video.current, (code) => found.current(code));
    scanner.current = reader;
    let live = true;
    reader.start().then(
      (can) => {
        if (!live) return;
        setMessage("Hold a barcode inside the box.");
        setLight(can.torch ? false : null);
      },
      (error: unknown) => {
        if (!live) return;
        setMessage(CAMERA_MESSAGES[cameraError(error)]);
        setProblem(true);
      },
    );
    return () => {
      live = false;
      reader.stop();
    };
  }, []);

  return (
    <div className="camera">
      <div className="viewfinder" hidden={problem}>
        <video ref={video} muted playsInline aria-label="Camera picture" />
        <div className="aim" aria-hidden="true" />
      </div>
      <p role="status" className={problem ? "error" : "muted"}>
        {message}
      </p>
      <div className="actions">
        {light !== null && (
          <button
            type="button"
            className="secondary"
            aria-pressed={light}
            onClick={() => {
              scanner.current?.setTorch(!light);
              setLight(!light);
            }}
          >
            Light
          </button>
        )}
        <button ref={stop} type="button" className="secondary" onClick={onClose}>
          {problem ? "Close" : "Stop the camera"}
        </button>
      </div>
    </div>
  );
}

/** The label form filled in from a USDA product, for "Edit to match my package". */
function usdaLabelForm(product: BarcodeProduct): LabelForm {
  const serving = product.serving !== null && product.servingUnit === product.basis ? product.serving : null;
  return labelFormFrom(displayName(product.name), product.brand === null ? null : displayName(product.brand), product,
                       product.basis, serving, product.labelCarbs ?? "total");
}

/** The label form filled in from an Open Food Facts product, per 100 of the basis chosen. */
function offLabelForm(product: OffProduct, basis: Basis | null): LabelForm {
  const unit = basis ?? "g";
  const per100 = offPer100(product);
  if (per100 === null) {
    return { ...EMPTY_LABEL, name: product.name ?? "", brand: product.brand ?? "", unit, labelCarbs: product.labelCarbs };
  }
  const serving = product.serving !== null && product.servingUnit === unit ? product.serving : null;
  return labelFormFrom(product.name ?? "", product.brand, per100, unit, serving, product.labelCarbs);
}

/** A food's values per serving (when known) and per 100 g or ml, and its ratio on its own. */
function Facts({ per100, basis, serving, servingLabel, netCarbs }: {
  per100: Per100;
  basis: Basis | null;
  serving: number | null;
  servingLabel: string | null;
  netCarbs: boolean;
}) {
  return (
    <dl className="facts">
      {serving !== null && basis !== null && (
        <>
          <dt>
            Per serving ({formatAmount(serving)} {basis}
            {servingLabel !== null ? `, ${servingLabel}` : ""})
          </dt>
          <dd>{factsLine(per100, serving)}</dd>
        </>
      )}
      <dt>Per 100 {basis ?? "g or ml"}</dt>
      <dd>{factsLine(per100, 100)}</dd>
      <dt>Ratio on its own</dt>
      <dd>{formatRatio(foodRatio(per100, netCarbs))}</dd>
    </dl>
  );
}

/** "Compare with Open Food Facts" on a USDA product: not asked yet, asking, or the answer. */
type OffCheck =
  | { kind: "idle" }
  | { kind: "looking" }
  | { kind: "missing" }
  | { kind: "error"; offline: boolean }
  | { kind: "found"; product: OffProduct };

/** Whose values a USDA product's card adds: USDA's, or Open Food Facts' once compared. */
type ValuesFrom = "usda" | "off";

/**
 * A product from USDA's data: its values, notes about them, where they're from, and a way to
 * compare them with Open Food Facts (asked only when tapped). Add and "Edit to match my
 * package" use the values the user chose.
 */
function UsdaCard({ code, product, netCarbs, food, onAdd, onEdit, onAddOff, onEditOff }: {
  code: string;
  product: BarcodeProduct;
  netCarbs: boolean;
  food: FoodDataState;
  onAdd: () => void;
  onEdit: () => void;
  onAddOff: (off: OffProduct, basis: Basis) => void;
  onEditOff: (off: OffProduct, basis: Basis) => void;
}) {
  const [labFood, setLabFood] = useState<string | null>(null);
  const [check, setCheck] = useState<OffCheck>({ kind: "idle" });
  const [valuesFrom, setValuesFrom] = useState<ValuesFrom>("usda");
  const answer = useRef<HTMLDivElement>(null);
  // Asking removes the link (or Try again) that had the focus: it goes to the answer instead.
  useEffect(() => {
    if (check.kind !== "idle" && focusLost()) answer.current?.focus();
  }, [check.kind]);
  // The lab-measured food that filled in the label's zeros, named in the product's notes.
  useEffect(() => {
    if (product.precise === null || food.data === null) return;
    let live = true;
    const id = product.precise[0];
    food.data.generic().then((foods) => live && setLabFood(foods.find((generic) => generic.id === id)?.name ?? null), () => {});
    return () => {
      live = false;
    };
  }, [product, food.data]);
  const compare = async () => {
    setCheck({ kind: "looking" });
    try {
      const found = await fetchOffProduct(code);
      setCheck(found === null ? { kind: "missing" } : { kind: "found", product: found });
    } catch (error) {
      setCheck({ kind: "error", offline: wasOffline(error) });
    }
  };
  // Open Food Facts' values, when the user picked them (taken as per 100 of USDA's basis if it doesn't say).
  const off = check.kind === "found" && valuesFrom === "off" && offPer100(check.product) !== null
    ? { product: check.product, basis: check.product.basis ?? product.basis }
    : null;
  const serving = product.serving !== null && product.servingUnit === product.basis ? product.serving : null;
  const source = describeSource({ kind: "usda", key: code, fdcId: product.fdcId, updatedYear: product.updatedYear,
                                  precise: product.precise !== null });
  return (
    <article className="product" aria-label={displayName(product.name)}>
      <CardTitle>{displayName(product.name)}</CardTitle>
      {product.brand !== null && <p className="brand">{displayName(product.brand)}</p>}
      <p className="muted">Barcode {printed(code)}</p>
      <Facts per100={product} basis={product.basis} serving={serving} servingLabel={product.household} netCarbs={netCarbs} />
      {productNotes(product, labFood).map((note) => (
        <p className="note" key={note}>
          {note}
        </p>
      ))}
      <p className="muted">
        {source.text} ·{" "}
        <a href={source.link!} target="_blank" rel="noreferrer">
          see the record
        </a>
        . Labels change: if your package shows different numbers, edit them to match.
      </p>
      {check.kind === "idle" && (
        <p className="muted">
          <button type="button" className="link-button" onClick={compare}>
            Compare with Open Food Facts
          </button>{" "}
          (sends the barcode to Open Food Facts)
        </p>
      )}
      {check.kind !== "idle" && (
        <div ref={answer} tabIndex={-1} aria-live="polite">
          {check.kind === "looking" && <p className="busy">Asking Open Food Facts…</p>}
          {check.kind === "missing" && <p className="muted">Open Food Facts doesn't have this product.</p>}
          {check.kind === "error" && (
            <p className="error">
              {offFailure(check.offline)}{" "}
              <button type="button" className="link-button" onClick={compare}>
                Try again
              </button>
            </p>
          )}
          {check.kind === "found" && (
            <OffComparison usda={product} off={check.product} netCarbs={netCarbs} valuesFrom={valuesFrom} onChoose={setValuesFrom} />
          )}
        </div>
      )}
      <div className="actions">
        <button type="button" className="primary" onClick={() => (off !== null ? onAddOff(off.product, off.basis) : onAdd())}>
          Add
        </button>
        <button type="button" className="secondary" onClick={() => (off !== null ? onEditOff(off.product, off.basis) : onEdit())}>
          Edit to match my package
        </button>
      </div>
    </article>
  );
}

const NUTRIENT_NAMES: Record<Nutrient, string> = {
  kcal: "Calories", fat: "Fat", protein: "Protein", carbs: "Carbs", fiber: "Fiber",
};

/** USDA's values next to Open Food Facts', and which to use. */
function OffComparison({ usda, off, netCarbs, valuesFrom, onChoose }: {
  usda: BarcodeProduct;
  off: OffProduct;
  netCarbs: boolean;
  valuesFrom: ValuesFrom;
  onChoose: (from: ValuesFrom) => void;
}) {
  const comparison = compareWithOff(usda, off);
  const offValues = offPer100(off);
  if (comparison === null || offValues === null) {
    return (
      <section className="comparison" aria-label="Open Food Facts">
        <p>Open Food Facts has this product, but its nutrition facts can't be used.</p>
        <OffCredit product={off} />
      </section>
    );
  }
  const show = (nutrient: Nutrient, value: number | null) =>
    value === null ? "–" : nutrient === "kcal" ? formatKcal(value) : `${formatGrams(value)} g`;
  const fiberAdded = fiberAddedNote(offValues, off.labelCarbs, "off", true);
  return (
    <section className="comparison" aria-labelledby="compare-title">
      <h4 id="compare-title">Compared with Open Food Facts</h4>
      {comparison.comparable ? (
        <>
          <table className="compare">
            <caption>
              {comparison.perServing
                ? `Per serving (${formatAmount(comparison.amount)} ${comparison.basis})`
                : `Per 100 ${comparison.basis}`}
            </caption>
            <thead>
              <tr>
                <td />
                <th scope="col">USDA</th>
                <th scope="col">Open Food Facts</th>
              </tr>
            </thead>
            <tbody>
              {comparison.values.map((row) => (
                <tr key={row.nutrient} className={row.differs ? "differs" : undefined}>
                  <th scope="row">
                    {NUTRIENT_NAMES[row.nutrient]}
                    {row.differs && <span className="visually-hidden"> (they differ)</span>}
                  </th>
                  <td>{show(row.nutrient, row.usda)}</td>
                  <td>{show(row.nutrient, row.off)}</td>
                </tr>
              ))}
              <tr>
                <th scope="row">Ratio on its own</th>
                <td>{formatRatio(foodRatio(usda, netCarbs))}</td>
                <td>{formatRatio(foodRatio(offValues, netCarbs))}</td>
              </tr>
            </tbody>
          </table>
          {comparison.assumedBasis && (
            <p className="muted">
              Open Food Facts doesn't say whether its values are per 100 g or per 100 ml, so they're taken as per 100{" "}
              {comparison.basis}, like USDA's.
            </p>
          )}
          <p>
            {comparison.differing.length === 0
              ? "They agree, within the label's rounding."
              : `They differ in ${joinWords(comparison.differing.map((nutrient) => NUTRIENT_NAMES[nutrient].toLowerCase()))}. `
                + "Use the one that matches your package, or edit the values to match it."}
          </p>
        </>
      ) : (
        <>
          <p className="note">
            USDA gives this product's values per 100 {comparison.usdaBasis} and Open Food Facts per 100 {comparison.offBasis},
            so they can't be compared directly. Open Food Facts' values:
          </p>
          <Facts
            per100={offValues}
            basis={comparison.offBasis}
            serving={off.serving !== null && off.servingUnit === comparison.offBasis ? off.serving : null}
            servingLabel={null}
            netCarbs={netCarbs}
          />
        </>
      )}
      {fiberAdded !== null && <p className="muted">{fiberAdded}</p>}
      {off.energyMismatch && (
        <p className="warning">Open Food Facts' values don't add up: the calories don't fit the fat, protein and carbs.</p>
      )}
      <OffCredit product={off} />
      <fieldset className="field">
        <legend>Use the values from</legend>
        {([["usda", "USDA"], ["off", "Open Food Facts"]] as const).map(([from, name]) => (
          <label className="choice" key={from}>
            <input type="radio" name="values-from" checked={valuesFrom === from} onChange={() => onChoose(from)} />
            {name}
          </label>
        ))}
      </fieldset>
    </section>
  );
}

/** Open Food Facts' data is under the Open Database License, which asks for this credit. */
function OffCredit({ product }: { product: OffProduct }) {
  return (
    <p className="muted">
      From{" "}
      <a href={product.url} target="_blank" rel="noreferrer">
        Open Food Facts
      </a>
      {product.lastEdited !== null && <>, last edited {formatDate(product.lastEdited)}</>}, under the Open Database License.
    </p>
  );
}

/** A product the user typed in or corrected for this barcode, which is found before USDA's. */
function MyProductCard({ code, product, netCarbs, onAdd, onEdit }: {
  code: string;
  product: MyProduct;
  netCarbs: boolean;
  onAdd: () => void;
  onEdit: () => void;
}) {
  return (
    <article className="product" aria-label={product.name}>
      <CardTitle>{product.name}</CardTitle>
      {product.brand !== null && <p className="brand">{product.brand}</p>}
      <p className="muted">
        Barcode {printed(code)} · your values from the package, saved on this device on {formatDate(product.saved)}
      </p>
      <Facts per100={product.per100} basis={product.basis} serving={product.serving} servingLabel={null} netCarbs={netCarbs} />
      <div className="actions">
        <button type="button" className="primary" onClick={onAdd}>
          Add
        </button>
        <button type="button" className="secondary" onClick={onEdit}>
          Edit
        </button>
      </div>
    </article>
  );
}

/** A product from Open Food Facts; when it doesn't say whether its values are per 100 g or ml, the user picks. */
function OffCard({ code, product, netCarbs, onAdd, onEdit }: {
  code: string;
  product: OffProduct;
  netCarbs: boolean;
  onAdd: (basis: Basis) => void;
  onEdit: (basis: Basis | null) => void;
}) {
  const [basis, setBasis] = useState<Basis | null>(product.basis);
  const name = product.name ?? `Product ${printed(code)}`;
  const per100 = offPer100(product);
  if (per100 === null) {
    return (
      <article className="product" aria-label={name}>
        <CardTitle>{name}</CardTitle>
        <p>Open Food Facts has this product, but its nutrition facts can't be used. Enter them from the label.</p>
        <OffCredit product={product} />
        <button type="button" className="primary" onClick={() => onEdit(basis)}>
          Enter from the label
        </button>
      </article>
    );
  }
  const serving = product.serving !== null && product.servingUnit === basis ? product.serving : null;
  const fiberAdded = fiberAddedNote(per100, product.labelCarbs, "off");
  return (
    <article className="product" aria-label={name}>
      <CardTitle>{name}</CardTitle>
      {product.brand !== null && <p className="brand">{product.brand}</p>}
      <p className="muted">Barcode {printed(code)}</p>
      {product.basis === null && (
        <fieldset className="field">
          <legend>Are these values per 100 g or per 100 ml?</legend>
          <p className="muted">Open Food Facts doesn't say. Check the package: drinks and other liquids are usually per 100 ml.</p>
          {(["g", "ml"] as const).map((unit) => (
            <label className="choice" key={unit}>
              <input type="radio" name="off-basis" checked={basis === unit} onChange={() => setBasis(unit)} />
              Per 100 {unit}
            </label>
          ))}
        </fieldset>
      )}
      <Facts per100={per100} basis={basis} serving={serving} servingLabel={null} netCarbs={netCarbs} />
      {fiberAdded !== null && <p className="note">{fiberAdded}</p>}
      {product.energyMismatch && (
        <p className="warning">
          These values don't add up: the calories don't fit the fat, protein and carbs. Check them against your package,
          and edit them if they differ.
        </p>
      )}
      <OffCredit product={product} />
      <div className="actions">
        <button type="button" className="primary" disabled={basis === null} onClick={() => basis !== null && onAdd(basis)}>
          Add
        </button>
        <button type="button" className="secondary" onClick={() => onEdit(basis)}>
          Edit to match my package
        </button>
      </div>
    </article>
  );
}

// ----------------------------------------------------------------------------- search

/** Searches the foods without a barcode by name. */
function SearchTab({ food, netCarbs, onAdd }: { food: FoodDataState; netCarbs: boolean; onAdd: (ingredient: Ingredient) => void }) {
  const { foods, error } = useGenericFoods(food);
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<GenericFood | null>(null);
  const deferred = useDeferredValue(query);
  const results = useMemo(() => (foods === null ? [] : searchFoods(foods, deferred)), [foods, deferred]);

  if (chosen !== null) {
    return <GenericChoice food={chosen} netCarbs={netCarbs} onAdd={onAdd} onBack={() => setChosen(null)} />;
  }
  return (
    <div className="search-tab">
      <label htmlFor="food-search">Search foods without a barcode</label>
      <input
        id="food-search"
        type="search"
        autoComplete="off"
        autoFocus
        value={query}
        placeholder="such as egg, butter, broccoli"
        onChange={(event) => setQuery(event.target.value)}
      />
      {error !== null && <p className="error">The food list couldn't load ({error}).</p>}
      {foods === null && error === null && <p className="busy">Loading the food list…</p>}
      {foods !== null && deferred.trim() !== "" && (
        <p className="muted" aria-live="polite">
          {results.length === 0 ? "No foods match." : results.length === 30 ? "The first 30 matches:" : `${results.length} matches:`}
        </p>
      )}
      <ul className="plain results">
        {results.map((result) => (
          <li key={result.id}>
            <button type="button" className="choice-button" onClick={() => setChosen(result)}>
              <strong>{result.name}</strong>
              <span className="muted">
                {" "}
                · per 100 g: fat {formatAmount(result.fat)} g · protein {formatAmount(result.protein)} g · carbs{" "}
                {formatAmount(result.carbs)} g
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A food picked from the search, with its amount: 100 g to start, or one of its portions. */
function GenericChoice({ food, netCarbs, onAdd, onBack }: {
  food: GenericFood;
  netCarbs: boolean;
  onAdd: (ingredient: Ingredient) => void;
  onBack: () => void;
}) {
  const [amount, setAmount] = useState<number | null>(100);
  const household = amount === null ? null : householdAmount({ basis: "g", portions: food.portions }, amount);
  const source = describeSource({ kind: "generic", id: food.id, dataset: food.source });
  return (
    <article className="product" aria-label={food.name}>
      <CardTitle>{food.name}</CardTitle>
      <Facts per100={food} basis="g" serving={null} servingLabel={null} netCarbs={netCarbs} />
      <p className="muted">
        {source.text} ·{" "}
        <a href={source.link!} target="_blank" rel="noreferrer">
          see the record
        </a>
      </p>
      <div className="field">
        <label htmlFor="generic-amount">Amount</label>
        <div className="amount">
          <NumberField id="generic-amount" value={amount} allowBlank onValue={setAmount} />
          <span className="unit">g</span>
          {household !== null && <span className="household">≈ {household}</span>}
        </div>
      </div>
      {food.portions.length > 0 && (
        <div className="portions" role="group" aria-label="Set the amount to">
          {food.portions.slice(0, 8).map(([label, grams]) => (
            <button type="button" key={label} onClick={() => setAmount(Math.round(grams * 10) / 10)}>
              {label} · {formatAmount(grams)} g
            </button>
          ))}
        </div>
      )}
      <div className="actions">
        <button
          type="button"
          className="primary"
          disabled={amount === null}
          onClick={() => amount !== null && onAdd(fromGenericFood(food, amount))}
        >
          Add
        </button>
        <button type="button" className="secondary" onClick={onBack}>
          Back to the results
        </button>
      </div>
    </article>
  );
}

// ----------------------------------------------------------------------------- label

/** The label's numbers, named as the label names them. */
const labelFields = (labelCarbs: LabelCarbs): [LabelField, string, string][] => [
  ["kcal", "Calories", "kcal"],
  ["fat", "Total fat", "g"],
  ["protein", "Protein", "g"],
  ["carbs", labelCarbs === "total" ? "Total carbohydrate" : "Carbohydrate", "g"],
  ["fiber", "Dietary fiber (optional)", "g"],
];

/** How labels list fiber: within the total carbohydrate, or apart from it (see nutrition.LabelCarbs). */
const LABEL_CARBS: [LabelCarbs, string][] = [
  ["total", "Part of the total carbohydrate (US and Canada)"],
  ["available", "Listed apart from the carbohydrate (Europe, Australia, New Zealand)"],
];

/**
 * Values typed from a nutrition label, per serving as printed. Mistakes are pointed out once Add
 * has been tried. With a barcode, the values are saved on the device for it (myProducts.ts).
 */
function LabelTab({ initial, barcodeKey, onAdd }: {
  initial: LabelForm;
  barcodeKey: string | null;
  onAdd: (ingredient: Ingredient) => void;
}) {
  const [form, setForm] = useState<LabelForm>(initial);
  const [tried, setTried] = useState(false);
  const result = useMemo(() => readLabel(form), [form]);
  const set = (field: LabelField, value: string) => setForm((current) => ({ ...current, [field]: value }));
  const error = (field: LabelField) => (tried ? result.errors[field] : undefined);
  const usable = Object.keys(result.errors).length === 0 && result.per100 !== null;

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const fields = event.currentTarget;
    flushSync(() => setTried(true));
    if (!usable) {
      // To the first field to fix, which then reads out its error.
      fields.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
      return;
    }
    if (barcodeKey !== null) {
      saveMyProduct(localStorage, barcodeKey, {
        name: form.name.trim(), brand: form.brand.trim() === "" ? null : form.brand.trim(), basis: result.basis,
        per100: result.per100!, serving: result.serving, labelCarbs: form.labelCarbs,
      });
    }
    onAdd(fromLabel(form.name, form.brand, result, barcodeKey));
  };

  const input = (field: LabelField, text: string, unit: string | null, props: { autoFocus?: boolean; inputMode?: "decimal" | "text" } = {}) => {
    const message = error(field);
    return (
      <div className="field" key={field}>
        <label htmlFor={`label-${field}`}>{text}</label>
        <div className={unit === null ? undefined : "amount"}>
          <input
            id={`label-${field}`}
            autoComplete="off"
            value={form[field]}
            onChange={(event) => set(field, event.target.value)}
            aria-invalid={message !== undefined || undefined}
            aria-describedby={message !== undefined ? `label-${field}-error` : undefined}
            {...props}
          />
          {unit !== null && <span className="unit">{unit}</span>}
        </div>
        {message !== undefined && (
          <p className="error" id={`label-${field}-error`}>
            {message}
          </p>
        )}
      </div>
    );
  };

  return (
    <form className="label-tab" onSubmit={submit} noValidate>
      {barcodeKey !== null && (
        <p className="muted">
          For barcode {printed(barcodeKey)}. These values are saved on this device, so the barcode finds them next time.
        </p>
      )}
      {input("name", "Name", null, { autoFocus: true, inputMode: "text" })}
      {input("brand", "Brand (optional)", null, { inputMode: "text" })}
      <div className="field">
        <label htmlFor="label-serving">Serving size</label>
        <div className="amount">
          <input
            id="label-serving"
            inputMode="decimal"
            autoComplete="off"
            value={form.serving}
            onChange={(event) => set("serving", event.target.value)}
            aria-invalid={error("serving") !== undefined || undefined}
            aria-describedby={error("serving") !== undefined ? "label-serving-error" : "label-serving-help"}
          />
          <select aria-label="Serving size unit" value={form.unit} onChange={(event) => set("unit", event.target.value)}>
            <option value="g">g</option>
            <option value="ml">ml</option>
          </select>
        </div>
        {error("serving") !== undefined ? (
          <p className="error" id="label-serving-error">
            {error("serving")}
          </p>
        ) : (
          <p className="muted" id="label-serving-help">
            The weight or volume in brackets, such as "2 tbsp (30 g)".
          </p>
        )}
      </div>
      {/* Before the numbers, so that the carbohydrate's name matches the label's as it's typed. */}
      <fieldset className="field">
        <legend>Fiber on the label</legend>
        {LABEL_CARBS.map(([style, text]) => (
          <label className="choice" key={style}>
            <input type="radio" name="label-carbs" checked={form.labelCarbs === style}
                   onChange={() => setForm((current) => ({ ...current, labelCarbs: style }))} />
            {text}
          </label>
        ))}
        {form.labelCarbs === "available" && (
          <p className="muted">The fiber is added to the carbs, as US labels count them.</p>
        )}
      </fieldset>
      <fieldset className="field">
        <legend>Per serving, as the label shows it</legend>
        {labelFields(form.labelCarbs).map(([field, text, unit]) => input(field, text, unit, { inputMode: "decimal" }))}
        <p className="muted">"&lt;1 g" can be typed as it is; it counts as 0.5 g.</p>
      </fieldset>
      {usable && result.notes.map((note) => <p className="note" key={note}>{note}</p>)}
      {usable && result.warning !== null && <p className="warning">{result.warning}</p>}
      <button type="submit" className="primary">
        Add
      </button>
    </form>
  );
}
