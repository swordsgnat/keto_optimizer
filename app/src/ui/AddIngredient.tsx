import { useDeferredValue, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { asPrinted, barcodeKeys, offCode, typedCandidates } from "../barcodes";
import { searchFoods, type BarcodeProduct, type GenericFood, type Per100 } from "../foodData";
import { displayName, formatAmount, formatRatio } from "../format";
import { EMPTY_LABEL, labelFormFrom, readLabel, type LabelField, type LabelForm } from "../labelEntry";
import { foodRatio, type Ingredient } from "../meal";
import { findMyProduct, saveMyProduct, type MyProduct } from "../myProducts";
import type { Basis } from "../nutrition";
import { fetchOffProduct, type OffProduct } from "../openFoodFacts";
import { CAMERA_MESSAGES, cameraError, cameraProblem, CameraScanner } from "../scanner";
import {
  describeSource, factsLine, fromBarcodeProduct, fromGenericFood, fromLabel, fromMyProduct, fromOffProduct,
  lookUpBarcode, productNotes, type BarcodeLookup,
} from "../sources";
import type { FoodDataState } from "./hooks";
import { NumberField } from "./NumberField";

type Tab = "barcode" | "search" | "label";

const OFFLINE = "you're offline, and this barcode's product data isn't on this device yet. Try again online, or enter it from the label";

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

  const add = (ingredient: Ingredient) => {
    onAdd(ingredient);
    onClose();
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
    <dialog ref={dialog} className="sheet" aria-labelledby="add-title" onClose={onClose}>
      <div className="sheet-head">
        <h2 id="add-title">Add an ingredient</h2>
        <button type="button" className="close" aria-label="Close" onClick={onClose}>
          ×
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

// ----------------------------------------------------------------------------- barcode

type BarcodeState =
  | { kind: "idle" }
  | { kind: "looking" }
  | { kind: "error"; message: string }
  | { kind: "mine"; key: string; product: MyProduct }
  | { kind: "usda"; key: string; product: BarcodeProduct; added: string | null }
  | BarcodeLookup
  | { kind: "off-looking"; key: string }
  | { kind: "off"; key: string; product: OffProduct }
  | { kind: "off-missing"; key: string }
  | { kind: "off-error"; key: string; message: string };

/** A key as the package prints it: 12 digits for a UPC-A, 13 for an EAN-13, 8 for an EAN-8. */
function printed(key: string): string {
  return asPrinted(offCode(key));
}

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

  const lookUpCode = async (code: string) => {
    if (food.data === null || code.trim() === "") return;
    const ask = ++asked.current;
    const show = (next: BarcodeState) => ask === asked.current && setState(next);
    const keys = [...barcodeKeys(code), ...typedCandidates(code).flatMap(barcodeKeys)];
    const mine = findMyProduct(localStorage, keys);
    if (mine !== null) {
      show({ kind: "mine", key: mine[0], product: mine[1] });
      return;
    }
    show({ kind: "looking" });
    try {
      const found = await lookUpBarcode(food.data, code);
      show(found.kind === "found" ? { kind: "usda", key: found.key, product: found.product, added: null } : found);
    } catch (error) {
      show({ kind: "error", message: navigator.onLine ? (error instanceof Error ? error.message : String(error)) : OFFLINE });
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

  const askOpenFoodFacts = async (key: string) => {
    const ask = ++asked.current;
    const show = (next: BarcodeState) => ask === asked.current && setState(next);
    show({ kind: "off-looking", key });
    try {
      const product = await fetchOffProduct(key);
      show(product === null ? { kind: "off-missing", key } : { kind: "off", key, product });
    } catch (error) {
      show({ kind: "off-error", key, message: navigator.onLine ? (error instanceof Error ? error.message : String(error)) : "you're offline" });
    }
  };

  const fromScratch = (key: string | null) => onEnterLabel(EMPTY_LABEL, key);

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
            <p className="error">The lookup didn't work: {state.message}</p>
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
                                                     state.product.basis, state.product.serving), state.key)}
          />
        )}
        {state.kind === "usda" && (
          <UsdaCard
            code={state.key}
            product={state.product}
            netCarbs={netCarbs}
            food={food}
            onAdd={() => onAdd(fromBarcodeProduct(state.key, state.product))}
            onEdit={() => onEnterLabel(usdaLabelForm(state.product), state.key)}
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
        {state.kind === "missing" && (
          <div>
            <p>
              {state.guessed === null
                ? `${printed(state.key)} isn't in the USDA data.`
                : `That isn't in the USDA data. It's probably missing ${state.guessed.added}, so the full barcode is `
                  + `most likely ${state.guessed.code}.`}
            </p>
            <div className="actions">
              <button type="button" className="primary" onClick={() => askOpenFoodFacts(state.key)}>
                Look it up on Open Food Facts
              </button>
              <button type="button" className="secondary" onClick={() => fromScratch(state.key)}>
                Enter from the label
              </button>
            </div>
            <p className="muted">Looking it up sends the barcode to Open Food Facts, a free, open database of food products.</p>
          </div>
        )}
        {state.kind === "off-looking" && <p className="busy">Asking Open Food Facts…</p>}
        {state.kind === "off-missing" && (
          <div>
            <p>Open Food Facts doesn't have {printed(state.key)} either. Enter its values from the label.</p>
            <button type="button" className="primary" onClick={() => fromScratch(state.key)}>
              Enter from the label
            </button>
          </div>
        )}
        {state.kind === "off-error" && (
          <div>
            <p className="error">Couldn't reach Open Food Facts ({state.message}).</p>
            <div className="actions">
              <button type="button" className="secondary" onClick={() => askOpenFoodFacts(state.key)}>
                Try again
              </button>
              <button type="button" className="secondary" onClick={() => fromScratch(state.key)}>
                Enter from the label
              </button>
            </div>
          </div>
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
        <button type="button" className="secondary" onClick={onClose}>
          {problem ? "Close" : "Stop the camera"}
        </button>
      </div>
    </div>
  );
}

function usdaLabelForm(product: BarcodeProduct): LabelForm {
  const serving = product.serving !== null && product.servingUnit === product.basis ? product.serving : null;
  return labelFormFrom(displayName(product.name), product.brand === null ? null : displayName(product.brand), product,
                       product.basis, serving);
}

function offLabelForm(product: OffProduct, basis: Basis | null): LabelForm {
  const unit = basis ?? "g";
  if (product.problem !== null) {
    return { ...EMPTY_LABEL, name: product.name ?? "", brand: product.brand ?? "", unit };
  }
  const values = product.values;
  const per100: Per100 = { kcal: values.kcal!, fat: values.fat!, protein: values.protein!, carbs: values.carbs!, fiber: values.fiber };
  const serving = product.serving !== null && product.servingUnit === unit ? product.serving : null;
  return labelFormFrom(product.name ?? "", product.brand, per100, unit, serving);
}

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

function UsdaCard({ code, product, netCarbs, food, onAdd, onEdit }: {
  code: string;
  product: BarcodeProduct;
  netCarbs: boolean;
  food: FoodDataState;
  onAdd: () => void;
  onEdit: () => void;
}) {
  const [labFood, setLabFood] = useState<string | null>(null);
  useEffect(() => {
    if (product.precise === null || food.data === null) return;
    let live = true;
    const id = product.precise[0];
    food.data.generic().then((foods) => live && setLabFood(foods.find((generic) => generic.id === id)?.name ?? null), () => {});
    return () => {
      live = false;
    };
  }, [product, food.data]);
  const serving = product.serving !== null && product.servingUnit === product.basis ? product.serving : null;
  const source = describeSource({ kind: "usda", key: code, fdcId: product.fdcId, updatedYear: product.updatedYear,
                                  precise: product.precise !== null });
  return (
    <article className="product" aria-label={displayName(product.name)}>
      <h3>{displayName(product.name)}</h3>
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
      <div className="actions">
        <button type="button" className="primary" onClick={onAdd}>
          Add
        </button>
        <button type="button" className="secondary" onClick={onEdit}>
          Edit to match my package
        </button>
      </div>
    </article>
  );
}

function MyProductCard({ code, product, netCarbs, onAdd, onEdit }: {
  code: string;
  product: MyProduct;
  netCarbs: boolean;
  onAdd: () => void;
  onEdit: () => void;
}) {
  return (
    <article className="product" aria-label={product.name}>
      <h3>{product.name}</h3>
      {product.brand !== null && <p className="brand">{product.brand}</p>}
      <p className="muted">
        Barcode {printed(code)} · your values from the package, saved on this device on {product.saved}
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

function OffCard({ code, product, netCarbs, onAdd, onEdit }: {
  code: string;
  product: OffProduct;
  netCarbs: boolean;
  onAdd: (basis: Basis) => void;
  onEdit: (basis: Basis | null) => void;
}) {
  const [basis, setBasis] = useState<Basis | null>(product.basis);
  const name = product.name ?? `Product ${printed(code)}`;
  const attribution = (
    <p className="muted">
      From{" "}
      <a href={product.url} target="_blank" rel="noreferrer">
        Open Food Facts
      </a>
      {product.lastEdited !== null && <>, last edited {product.lastEdited}</>}, under the Open Database License.
    </p>
  );
  if (product.problem !== null) {
    return (
      <article className="product" aria-label={name}>
        <h3>{name}</h3>
        <p>Open Food Facts has this product, but its nutrition facts can't be used. Enter them from the label.</p>
        {attribution}
        <button type="button" className="primary" onClick={() => onEdit(basis)}>
          Enter from the label
        </button>
      </article>
    );
  }
  const values = product.values;
  const per100: Per100 = { kcal: values.kcal!, fat: values.fat!, protein: values.protein!, carbs: values.carbs!, fiber: values.fiber };
  const serving = product.serving !== null && product.servingUnit === basis ? product.serving : null;
  return (
    <article className="product" aria-label={name}>
      <h3>{name}</h3>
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
      {product.energyMismatch && (
        <p className="warning">
          These values don't add up: the calories don't fit the fat, protein and carbs. Check them against your package,
          and edit them if they differ.
        </p>
      )}
      {attribution}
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

function SearchTab({ food, netCarbs, onAdd }: { food: FoodDataState; netCarbs: boolean; onAdd: (ingredient: Ingredient) => void }) {
  const [foods, setFoods] = useState<GenericFood[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<GenericFood | null>(null);
  const deferred = useDeferredValue(query);
  const results = useMemo(() => (foods === null ? [] : searchFoods(foods, deferred)), [foods, deferred]);

  useEffect(() => {
    if (food.data === null) return;
    let live = true;
    food.data.generic().then(
      (loaded) => live && setFoods(loaded),
      (failure: unknown) => live && setError(failure instanceof Error ? failure.message : String(failure)),
    );
    return () => {
      live = false;
    };
  }, [food.data]);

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

function GenericChoice({ food, netCarbs, onAdd, onBack }: {
  food: GenericFood;
  netCarbs: boolean;
  onAdd: (ingredient: Ingredient) => void;
  onBack: () => void;
}) {
  const [amount, setAmount] = useState<number | null>(100);
  const source = describeSource({ kind: "generic", id: food.id, dataset: food.source });
  return (
    <article className="product" aria-label={food.name}>
      <h3>{food.name}</h3>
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

const LABEL_FIELDS: [LabelField, string, string][] = [
  ["kcal", "Calories", "kcal"],
  ["fat", "Total fat", "g"],
  ["protein", "Protein", "g"],
  ["carbs", "Total carbohydrate", "g"],
  ["fiber", "Dietary fiber (optional)", "g"],
];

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

  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (!usable) return;
    if (barcodeKey !== null) {
      saveMyProduct(localStorage, barcodeKey, {
        name: form.name.trim(), brand: form.brand.trim() === "" ? null : form.brand.trim(), basis: result.basis,
        per100: result.per100!, serving: result.serving,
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
      <fieldset className="field">
        <legend>Per serving, as the label shows it</legend>
        {LABEL_FIELDS.map(([field, text, unit]) => input(field, text, unit, { inputMode: "decimal" }))}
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
