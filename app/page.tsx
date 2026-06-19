"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { probAtLeastOneInHand } from "@/lib/hypergeometric";
import { valueCard, type MatchupInput } from "@/lib/valuation";
import { autocompleteCardNames } from "@/lib/scryfall";
import { lookupBaseWinrate } from "@/lib/matchup";
import type { MetaResponse, WinrateResponse } from "@/lib/types";

// ---- Persisted plan model -------------------------------------------------

interface Cell {
  inPlay: string; // copies brought in on the play ("" = none)
  inDraw: string; // copies brought in on the draw ("" = same as play)
  cardWr: string; // winrate % with card in opening hand ("" = no data)
}
interface CardRow {
  id: string;
  name: string;
  copies: string; // total copies you run (default for new matchups)
  comment: string;
  cells: Record<string, Cell>; // keyed by opponent deck key
}
// One maindeck cell: copies boarded OUT on the play / draw.
interface MainCell {
  outPlay: string;
  outDraw: string; // "" = same as play
}
// A maindeck card and how many copies it's boarded OUT per matchup.
interface MainRow {
  id: string;
  name: string;
  copies: string; // copies in the maindeck
  comment: string;
  out: Record<string, MainCell>; // opponent key -> boarded-out counts
}

const emptyCell = (): Cell => ({ inPlay: "", inDraw: "", cardWr: "" });
const emptyOut = (): MainCell => ({ outPlay: "", outDraw: "" });
/** Draw value defaults to the play value when left blank. */
const effDraw = (draw: string, play: string) =>
  draw.trim() === "" ? play : draw;

// Migrate persisted plans saved before the play/draw split.
function migrateCards(cards: unknown[]): CardRow[] {
  return (cards as CardRow[]).map((c) => ({
    ...c,
    cells: Object.fromEntries(
      Object.entries(c.cells ?? {}).map(([k, v]) => {
        const old = v as Partial<Cell> & { boardIn?: string };
        return [
          k,
          {
            inPlay: old.inPlay ?? old.boardIn ?? "",
            inDraw: old.inDraw ?? "",
            cardWr: old.cardWr ?? "",
          },
        ];
      }),
    ),
  }));
}
function migrateMaindeck(rows: unknown[]): MainRow[] {
  return (rows as MainRow[]).map((r) => ({
    ...r,
    out: Object.fromEntries(
      Object.entries(r.out ?? {}).map(([k, v]) => {
        const old = v as MainCell | string;
        return [
          k,
          typeof old === "string"
            ? { outPlay: old, outDraw: "" }
            : { outPlay: old.outPlay ?? "", outDraw: old.outDraw ?? "" },
        ];
      }),
    ),
  }));
}

const STORAGE_KEY = "sideboardr8r.plan.modern";
const FALLBACK_WR = 0.5; // used when mtgdecks has no winrate for a matchup

let idSeq = 0;
const newId = () => `card-${Date.now()}-${idSeq++}`;

function emptyCard(): CardRow {
  return { id: newId(), name: "", copies: "", comment: "", cells: {} };
}
function emptyMain(): MainRow {
  return { id: newId(), name: "", copies: "", comment: "", out: {} };
}

// ---- Input validation -----------------------------------------------------

/** A non-negative integer, optionally capped at `max`. Empty is allowed (none). */
function isValidCount(value: string, max?: number): boolean {
  if (value.trim() === "") return true;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0) return false;
  if (max != null && n > max) return false;
  return true;
}
/** A number in [0, 100]. Empty is allowed (no data). */
function isValidPercent(value: string): boolean {
  if (value.trim() === "") return true;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 && n <= 100;
}

// A validated text input (no native number spinners). Goes red when invalid.
function NumInput({
  value,
  onChange,
  valid,
  placeholder,
  title,
  className = "",
  inputMode = "numeric",
}: {
  value: string;
  onChange: (v: string) => void;
  valid: boolean;
  placeholder?: string;
  title?: string;
  className?: string;
  inputMode?: "numeric" | "decimal";
}) {
  return (
    <input
      type="text"
      inputMode={inputMode}
      className={`${className} ${valid ? "" : "invalid"}`.trim()}
      value={value}
      placeholder={placeholder}
      title={title}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

// Sideboard cell: copies in on the play / draw (top row), winrate below.
function SideboardCell({
  cell,
  copies,
  onChange,
}: {
  cell: Cell;
  copies: string;
  onChange: (patch: Partial<Cell>) => void;
}) {
  const maxIn = Math.min(4, Number(copies) || 4);
  return (
    <div className="cell-widget">
      <div className="cell-row">
        <NumInput
          placeholder="P"
          title="Copies boarded in on the play"
          value={cell.inPlay}
          valid={isValidCount(cell.inPlay, maxIn)}
          onChange={(v) => onChange({ inPlay: v })}
        />
        <NumInput
          placeholder="D"
          title="Copies boarded in on the draw (blank = same as play)"
          value={cell.inDraw}
          valid={isValidCount(cell.inDraw, maxIn)}
          onChange={(v) => onChange({ inDraw: v })}
        />
      </div>
      <div className="cell-row">
        <NumInput
          className="win-input"
          inputMode="decimal"
          placeholder="win%"
          title="Winrate when the card is in your opening hand (0–100)"
          value={cell.cardWr}
          valid={isValidPercent(cell.cardWr)}
          onChange={(v) => onChange({ cardWr: v })}
        />
      </div>
    </div>
  );
}

// Maindeck cell: copies boarded out on the play / draw.
function MaindeckCell({
  cell,
  copies,
  onChange,
}: {
  cell: MainCell;
  copies: string;
  onChange: (patch: Partial<MainCell>) => void;
}) {
  const maxOut = Math.min(4, Number(copies) || 4);
  return (
    <div className="cell-widget">
      <div className="cell-row">
        <NumInput
          placeholder="P"
          title="Copies boarded out on the play"
          value={cell.outPlay}
          valid={isValidCount(cell.outPlay, maxOut)}
          onChange={(v) => onChange({ outPlay: v })}
        />
        <NumInput
          placeholder="D"
          title="Copies boarded out on the draw (blank = same as play)"
          value={cell.outDraw}
          valid={isValidCount(cell.outDraw, maxOut)}
          onChange={(v) => onChange({ outDraw: v })}
        />
      </div>
    </div>
  );
}

// One balance value (play or draw), colored green at 0, red otherwise.
function BalanceValue({ b }: { b: number }) {
  return (
    <span
      className="bal"
      style={{
        backgroundColor:
          b === 0 ? "rgba(47, 158, 107, 0.30)" : "rgba(212, 86, 74, 0.45)",
      }}
    >
      {b > 0 ? `+${b}` : b}
    </span>
  );
}

// Background color for a value cell, scaled red→green like the spreadsheet.
function valueColor(v: number, maxAbs: number): string {
  if (maxAbs === 0 || v === 0) return "transparent";
  const t = Math.min(1, Math.abs(v) / maxAbs);
  const alpha = 0.15 + 0.55 * t;
  return v > 0
    ? `rgba(47, 158, 107, ${alpha})`
    : `rgba(212, 86, 74, ${alpha})`;
}
// Opaque background for the (sticky) value cell: tint layered over the panel so
// scrolling matchup columns don't show through.
function valueBg(v: number, maxAbs: number): string {
  const c = valueColor(v, maxAbs);
  if (c === "transparent") return "var(--panel)";
  return `linear-gradient(0deg, ${c}, ${c}), var(--panel)`;
}

// A deck name that scales its font size down to fit its (fixed-width) column
// on a single line, so every column header can be the same width.
const NAME_MAX_FONT = 13;
const NAME_MIN_FONT = 8;
const NAME_MAX_LINES = 2;
const NAME_LINE_HEIGHT = 1.15;
function FitDeckName({ name }: { name: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [fontPx, setFontPx] = useState(NAME_MAX_FONT);

  useLayoutEffect(() => {
    const el = ref.current;
    const parent = el?.parentElement;
    if (!el || !parent) return;
    // Shrink the font until the (wrapping) name fits within the column width
    // and at most NAME_MAX_LINES lines.
    let f = NAME_MAX_FONT;
    el.style.fontSize = `${f}px`;
    for (let i = 0; i < 40 && f > NAME_MIN_FONT; i++) {
      const fitsHeight =
        el.scrollHeight <= Math.ceil(NAME_LINE_HEIGHT * f * NAME_MAX_LINES) + 1;
      const fitsWidth = el.scrollWidth <= parent.clientWidth + 1;
      if (fitsHeight && fitsWidth) break;
      f -= 0.5;
      el.style.fontSize = `${f}px`;
    }
    setFontPx(f);
  }, [name]);

  return (
    <span ref={ref} className="fit-name" style={{ fontSize: fontPx }}>
      {name}
    </span>
  );
}

export default function Home() {
  const [meta, setMeta] = useState<MetaResponse | null>(null);
  const [winrates, setWinrates] = useState<WinrateResponse | null>(null);
  const [yourDeck, setYourDeck] = useState<string>("");
  const [cards, setCards] = useState<CardRow[]>([]);
  const [maindeck, setMaindeck] = useState<MainRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Moxfield import.
  const [moxUrl, setMoxUrl] = useState("");
  const [importing, setImporting] = useState(false);

  // Scryfall card-name autocomplete: suggestions for the focused name input,
  // plus a set of names confirmed to be real cards (for the ✓ indicator).
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [validNames, setValidNames] = useState<Set<string>>(new Set());
  const lookupTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lookupAbort = useRef<AbortController | null>(null);

  function lookupCardName(value: string) {
    if (lookupTimer.current) clearTimeout(lookupTimer.current);
    lookupAbort.current?.abort();
    const q = value.trim();
    if (q.length < 2) {
      setSuggestions([]);
      return;
    }
    lookupTimer.current = setTimeout(async () => {
      const ctrl = new AbortController();
      lookupAbort.current = ctrl;
      try {
        const names = await autocompleteCardNames(q, ctrl.signal);
        setSuggestions(names);
        // Confirm exact matches (case-insensitive) as valid card names.
        const match = names.find((n) => n.toLowerCase() === q.toLowerCase());
        if (match) {
          setValidNames((prev) => new Set(prev).add(match.toLowerCase()));
        }
      } catch {
        // Aborted or network error — leave previous suggestions in place.
      }
    }, 200);
  }

  // Restore saved plan.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw);
        setCards(migrateCards(saved.cards ?? []));
        setMaindeck(migrateMaindeck(saved.maindeck ?? []));
        setYourDeck(saved.yourDeck ?? "");
      } else {
        setCards([emptyCard()]);
      }
    } catch {
      setCards([emptyCard()]);
    }
  }, []);

  // Validate any not-yet-checked card names against Scryfall, one at a time
  // (spaced out to respect Scryfall's rate-limit guidance).
  const validatedAttempts = useRef<Set<string>>(new Set());
  useEffect(() => {
    const pending = [
      ...new Set(
        [...cards, ...maindeck]
          .map((c) => c.name.trim())
          .filter((n) => n.length >= 2)
          .map((n) => n.toLowerCase()),
      ),
    ].filter(
      (n) => !validNames.has(n) && !validatedAttempts.current.has(n),
    );
    if (pending.length === 0) return;

    let cancelled = false;
    (async () => {
      for (const name of pending) {
        validatedAttempts.current.add(name);
        try {
          const names = await autocompleteCardNames(name);
          if (cancelled) return;
          if (names.some((n) => n.toLowerCase() === name)) {
            setValidNames((prev) => new Set(prev).add(name));
          }
        } catch {
          /* ignore */
        }
        await new Promise((r) => setTimeout(r, 120));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [cards, maindeck, validNames]);

  // Persist plan.
  useEffect(() => {
    if (cards.length === 0 && maindeck.length === 0) return;
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ cards, maindeck, yourDeck }),
    );
  }, [cards, maindeck, yourDeck]);

  async function loadData() {
    setLoading(true);
    setError(null);
    try {
      const [m, w] = await Promise.all([
        fetch("/api/meta").then((r) => r.json()),
        fetch("/api/winrates").then((r) => r.json()),
      ]);
      if (m.error) throw new Error(`Meta: ${m.error}`);
      if (w.error) throw new Error(`Winrates: ${w.error}`);
      setMeta(m);
      setWinrates(w);
      // Default "your deck" to the biggest meta deck that exists in the matrix.
      if (!yourDeck) {
        const first = (m as MetaResponse).decks.find((d) => w.matrix[d.key]);
        if (first) setYourDeck(first.key);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load data");
    } finally {
      setLoading(false);
    }
  }

  // Auto-load once on mount.
  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Columns = metagame decks (from goldfish), joined to base winrates. Falls
  // back to the inverted opponent row when there's no direct matchup column.
  const columns = useMemo(() => {
    if (!meta) return [];
    const matrix = winrates?.matrix ?? {};
    return meta.decks.map((d) => {
      const base = yourDeck ? lookupBaseWinrate(matrix, yourDeck, d.key) : null;
      return {
        key: d.key,
        name: d.name,
        share: d.share,
        baseWinrate: base?.winrate ?? null,
        matches: base?.matches ?? 0,
        derived: base?.derived ?? false,
      };
    });
  }, [meta, winrates, yourDeck]);

  // Per-card valuation (expected overall winrate points added).
  const valuations = useMemo(() => {
    return cards.map((card) => {
      const inputs: MatchupInput[] = columns.map((col) => {
        const cell = card.cells[col.key] ?? emptyCell();
        const inPlay = Number(cell.inPlay) || 0;
        const inDraw = Number(effDraw(cell.inDraw, cell.inPlay)) || 0;
        const cardWr = cell.cardWr === "" ? undefined : Number(cell.cardWr) / 100;
        return {
          opponentKey: col.key,
          metaShare: col.share,
          baseWinrate: col.baseWinrate ?? FALLBACK_WR,
          boardInPlay: inPlay,
          boardInDraw: inDraw,
          cardWinrate: cardWr,
        };
      });
      return valueCard(inputs);
    });
  }, [cards, columns]);

  const maxAbsValue = useMemo(
    () => Math.max(0, ...valuations.map((v) => Math.abs(v.totalValue * 100))),
    [valuations],
  );

  // ---- Mutations ----------------------------------------------------------

  function updateCard(id: string, patch: Partial<CardRow>) {
    setCards((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  }
  function updateCell(id: string, colKey: string, patch: Partial<Cell>) {
    setCards((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c;
        const cell = c.cells[colKey] ?? emptyCell();
        return { ...c, cells: { ...c.cells, [colKey]: { ...cell, ...patch } } };
      }),
    );
  }
  function addCard() {
    setCards((prev) => [...prev, emptyCard()]);
  }
  function removeCard(id: string) {
    setCards((prev) => prev.filter((c) => c.id !== id));
  }

  function updateMain(id: string, patch: Partial<MainRow>) {
    setMaindeck((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }
  function updateMainOut(id: string, colKey: string, patch: Partial<MainCell>) {
    setMaindeck((prev) =>
      prev.map((r) => {
        if (r.id !== id) return r;
        const cell = r.out[colKey] ?? emptyOut();
        return { ...r, out: { ...r.out, [colKey]: { ...cell, ...patch } } };
      }),
    );
  }
  function addMainRow() {
    setMaindeck((prev) => [...prev, emptyMain()]);
  }
  function removeMainRow(id: string) {
    setMaindeck((prev) => prev.filter((r) => r.id !== id));
  }

  // Import a Moxfield deck: replace sideboard + maindeck with its lists.
  async function importMoxfield() {
    if (!moxUrl.trim()) return;
    setImporting(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/moxfield?url=${encodeURIComponent(moxUrl.trim())}`,
      ).then((r) => r.json());
      if (res.error) throw new Error(`Moxfield: ${res.error}`);
      setCards(
        (res.sideboard as { name: string; quantity: number }[]).map((c) => ({
          id: newId(),
          name: c.name,
          copies: String(c.quantity),
          comment: "",
          cells: {},
        })),
      );
      setMaindeck(
        (res.mainboard as { name: string; quantity: number }[]).map((c) => ({
          id: newId(),
          name: c.name,
          copies: String(c.quantity),
          comment: "",
          out: {},
        })),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to import deck");
    } finally {
      setImporting(false);
    }
  }

  // Per-matchup totals, separately for the play and the draw: copies boarded in
  // (sideboard), out (maindeck), and the balance (should be 0 on each — you put
  // in exactly what you take out). Draw counts default to the play counts.
  const totals = useMemo(() => {
    const out: Record<
      string,
      {
        inPlay: number;
        inDraw: number;
        outPlay: number;
        outDraw: number;
        balancePlay: number;
        balanceDraw: number;
      }
    > = {};
    for (const col of columns) {
      let inPlay = 0,
        inDraw = 0,
        outPlay = 0,
        outDraw = 0;
      for (const c of cards) {
        const cell = c.cells[col.key];
        if (!cell) continue;
        inPlay += Number(cell.inPlay) || 0;
        inDraw += Number(effDraw(cell.inDraw, cell.inPlay)) || 0;
      }
      for (const r of maindeck) {
        const cell = r.out[col.key];
        if (!cell) continue;
        outPlay += Number(cell.outPlay) || 0;
        outDraw += Number(effDraw(cell.outDraw, cell.outPlay)) || 0;
      }
      out[col.key] = {
        inPlay,
        inDraw,
        outPlay,
        outDraw,
        balancePlay: inPlay - outPlay,
        balanceDraw: inDraw - outDraw,
      };
    }
    return out;
  }, [cards, maindeck, columns]);

  const ready = meta && winrates;

  return (
    <main>
      <h1>sideboardr8r</h1>
      <p className="subtitle">
        Plan your Modern sideboard and value each card against the live
        metagame.
      </p>

      <div className="toolbar">
        <button onClick={loadData} disabled={loading}>
          {loading ? "Loading…" : "Refresh metagame data"}
        </button>

        {ready && (
          <span>
            <label htmlFor="yourdeck">Your deck</label>
            <select
              id="yourdeck"
              value={yourDeck}
              onChange={(e) => setYourDeck(e.target.value)}
            >
              <option value="">— select for base winrates —</option>
              {winrates!.decks.map((d) => (
                <option key={d.key} value={d.key}>
                  {d.name}
                </option>
              ))}
            </select>
          </span>
        )}

        <button className="secondary" onClick={addCard} disabled={!ready}>
          + Add card
        </button>

        <span className="mox-import">
          <input
            className="mox-input"
            placeholder="Moxfield deck URL"
            value={moxUrl}
            onChange={(e) => setMoxUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") importMoxfield();
            }}
          />
          <button
            className="secondary"
            onClick={importMoxfield}
            disabled={importing || !moxUrl.trim()}
          >
            {importing ? "Importing…" : "Import from Moxfield"}
          </button>
        </span>

        {error && <span className="status error">⚠ {error}</span>}
        {ready && !error && (
          <span className="status">
            meta: {meta!.decks.length} decks · winrates:{" "}
            {winrates!.decks.length} decks · updated{" "}
            {new Date(meta!.fetchedAt).toLocaleTimeString()}
          </span>
        )}
      </div>

      {!ready && !error && (
        <p className="status">Fetching live Modern metagame data…</p>
      )}

      <datalist id="scryfall-cards">
        {suggestions.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>

      {ready && (
        <div className="matrix-wrap">
          <table>
            <thead>
              <tr>
                <th className="col-card">Card / # copies</th>
                <th
                  className="col-count"
                  title="Number of matchups this card is sided in (sideboard) / out (maindeck)"
                >
                  <div className="deckname">Sided</div>
                  <div className="share">in / out</div>
                </th>
                <th className="col-value">Meta Value</th>
                {columns.map((col) => (
                  <th key={col.key} className="matchup-col">
                    <div className="deckname">
                      <FitDeckName name={col.name} />
                    </div>
                    <div className="share">
                      {(col.share * 100).toFixed(1)}% meta
                    </div>
                    {col.baseWinrate != null ? (
                      <div
                        className="basewr"
                        title={
                          col.derived
                            ? "Derived by inverting the opponent's matchup row"
                            : "Direct matchup winrate"
                        }
                      >
                        base {col.derived ? "~" : ""}
                        {(col.baseWinrate * 100).toFixed(0)}%
                      </div>
                    ) : (
                      <div className="nodata">no base wr</div>
                    )}
                  </th>
                ))}
                <th>Comment</th>
              </tr>
            </thead>

            <tbody>
              {cards.map((card, ci) => {
                const val = valuations[ci];
                const valPts = val.totalValue * 100;
                const sidedIn = columns.reduce((n, col) => {
                  const c = card.cells[col.key];
                  if (!c) return n;
                  const ip = Number(c.inPlay) || 0;
                  const idr = Number(effDraw(c.inDraw, c.inPlay)) || 0;
                  return n + (ip > 0 || idr > 0 ? 1 : 0);
                }, 0);
                return (
                  <tr key={card.id}>
                    <td className="col-card">
                      <button
                        className="remove-btn"
                        title="Remove card"
                        onClick={() => removeCard(card.id)}
                      >
                        ×
                      </button>
                      <input
                        className="card-name-input"
                        placeholder="Card name"
                        list="scryfall-cards"
                        autoComplete="off"
                        value={card.name}
                        onChange={(e) => {
                          updateCard(card.id, { name: e.target.value });
                          lookupCardName(e.target.value);
                        }}
                      />
                      <span
                        className="card-valid"
                        title={
                          validNames.has(card.name.trim().toLowerCase())
                            ? "Recognized by Scryfall"
                            : ""
                        }
                      >
                        {card.name.trim() &&
                        validNames.has(card.name.trim().toLowerCase())
                          ? "✓"
                          : ""}
                      </span>{" "}
                      <NumInput
                        className="copies-input"
                        placeholder="#"
                        value={card.copies}
                        valid={isValidCount(card.copies, 4)}
                        title="Total copies you run (0–4)"
                        onChange={(v) => updateCard(card.id, { copies: v })}
                      />
                    </td>

                    <td
                      className="col-count"
                      title="Matchups this card is sided in"
                    >
                      {sidedIn || ""}
                    </td>
                    <td
                      className="col-value value-cell"
                      style={{ background: valueBg(valPts, maxAbsValue) }}
                      title="Expected overall winrate points added across the metagame"
                    >
                      {valPts >= 0 ? "+" : ""}
                      {valPts.toFixed(2)}
                    </td>

                    {columns.map((col) => (
                      <td key={col.key} className="matchup-col">
                        <SideboardCell
                          cell={card.cells[col.key] ?? emptyCell()}
                          copies={card.copies}
                          onChange={(patch) =>
                            updateCell(card.id, col.key, patch)
                          }
                        />
                      </td>
                    ))}

                    <td>
                      <input
                        placeholder="notes"
                        value={card.comment}
                        onChange={(e) =>
                          updateCard(card.id, { comment: e.target.value })
                        }
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>

            {/* Sideboard "in" totals (play / draw) */}
            <tbody>
              <tr className="summary-row">
                <td className="col-card">Total boarded in (play / draw)</td>
                <td className="col-count" />
                <td className="col-value" />
                {columns.map((col) => {
                  const t = totals[col.key];
                  return (
                    <td key={col.key} className="matchup-col">
                      <div className="cell-row">
                        <span className="bal plain">{t?.inPlay || 0}</span>
                        <span className="bal plain">{t?.inDraw || 0}</span>
                      </div>
                    </td>
                  );
                })}
                <td />
              </tr>
            </tbody>

            {/* Maindeck section: cards boarded out */}
            <tbody>
              <tr className="section-row">
                <td colSpan={columns.length + 4}>
                  <span className="section-title">
                    Maindeck — cards boarded out
                  </span>
                  <button className="secondary tiny" onClick={addMainRow}>
                    + Add maindeck card
                  </button>
                </td>
              </tr>

              {maindeck.map((row) => {
                const sidedOut = columns.reduce((n, col) => {
                  const c = row.out[col.key];
                  if (!c) return n;
                  const op = Number(c.outPlay) || 0;
                  const odr = Number(effDraw(c.outDraw, c.outPlay)) || 0;
                  return n + (op > 0 || odr > 0 ? 1 : 0);
                }, 0);
                return (
                <tr key={row.id}>
                  <td className="col-card">
                    <button
                      className="remove-btn"
                      title="Remove card"
                      onClick={() => removeMainRow(row.id)}
                    >
                      ×
                    </button>
                    <input
                      className="card-name-input"
                      placeholder="Card name"
                      list="scryfall-cards"
                      autoComplete="off"
                      value={row.name}
                      onChange={(e) => {
                        updateMain(row.id, { name: e.target.value });
                        lookupCardName(e.target.value);
                      }}
                    />
                    <span className="card-valid">
                      {row.name.trim() &&
                      validNames.has(row.name.trim().toLowerCase())
                        ? "✓"
                        : ""}
                    </span>{" "}
                    <NumInput
                      className="copies-input"
                      placeholder="#"
                      value={row.copies}
                      valid={isValidCount(row.copies, 4)}
                      title="Copies in your maindeck (0–4)"
                      onChange={(v) => updateMain(row.id, { copies: v })}
                    />
                  </td>

                  <td
                    className="col-count"
                    title="Matchups this card is sided out"
                  >
                    {sidedOut || ""}
                  </td>
                  <td className="col-value" />

                  {columns.map((col) => (
                    <td key={col.key} className="matchup-col">
                      <MaindeckCell
                        cell={row.out[col.key] ?? emptyOut()}
                        copies={row.copies}
                        onChange={(patch) =>
                          updateMainOut(row.id, col.key, patch)
                        }
                      />
                    </td>
                  ))}

                  <td>
                    <input
                      placeholder="notes"
                      value={row.comment}
                      onChange={(e) =>
                        updateMain(row.id, { comment: e.target.value })
                      }
                    />
                  </td>
                </tr>
                );
              })}

              {/* Balance check: in − out per matchup, play / draw (should be 0) */}
              <tr className="summary-row balance-row">
                <td className="col-card">Balance — in − out (play / draw)</td>
                <td className="col-count" />
                <td className="col-value" />
                {columns.map((col) => {
                  const t = totals[col.key];
                  const bp = t?.balancePlay ?? 0;
                  const bd = t?.balanceDraw ?? 0;
                  return (
                    <td
                      key={col.key}
                      className="matchup-col"
                      title={
                        bp === 0 && bd === 0
                          ? "Balanced"
                          : `play in ${t?.inPlay ?? 0}/out ${
                              t?.outPlay ?? 0
                            } · draw in ${t?.inDraw ?? 0}/out ${t?.outDraw ?? 0}`
                      }
                    >
                      <div className="cell-row">
                        <BalanceValue b={bp} />
                        <BalanceValue b={bd} />
                      </div>
                    </td>
                  );
                })}
                <td />
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {ready && (
        <div className="legend">
          <strong>How the Meta Value is computed</strong> — for each matchup:{" "}
          <code>
            meta share × P(draw ≥1 copy) × (with-card winrate − base winrate)
          </code>
          , summed across the field. It estimates the expected percentage points
          the card adds to your overall match winrate, discounted by how often
          you actually draw it. Per-cell, the top row is copies boarded in on the{" "}
          <code>P</code>lay / <code>D</code>raw (leave draw blank to copy the
          play), and <code>win%</code> below is your winrate with the card in your
          opening hand. The draw probability blends the play (7-card hand) and
          draw (8-card hand) cases 50/50. The <strong>Balance</strong> row checks
          that copies in equals copies out for each matchup, on the play and on
          the draw. Base winrates come from mtgdecks.net for your selected deck;
          meta shares from MTGGoldfish. P(≥1) at 1/2/3/4 copies (play) ≈{" "}
          {[1, 2, 3, 4]
            .map((n) => `${(probAtLeastOneInHand(n) * 100).toFixed(0)}%`)
            .join(" / ")}
          .
        </div>
      )}
    </main>
  );
}
