import { AnimatePresence, motion } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState, type MutableRefObject } from "react";
import { isKept } from "../categories";
import type { Pass } from "../store/db";
import type { PassFields } from "../scan/importer";
import { deletePass, updatePass } from "../store/passes";
import { CodeView, useImageUrl } from "./CodeView";
import { CodeLoop } from "./CodeLoop";
import { Crop } from "./Crop";
import { Fields, fieldsOf } from "./Fields";
import { prettyFormat } from "./format";
import { Postmark, postmarkDate } from "./Postmark";
import { bitStrip, bytesOf, microline, serialOf } from "./print";
import { QrImage } from "./qr";
import { ticketImage } from "./shareImage";
import { outline, shapeOf, type Shape } from "./shapes";
import { TicketHead } from "./TicketHead";
import { ticketFacts, ticketText } from "./ticketText";

/** The pieces of an open ticket, used by the wallet stack. */

export type Action = "edit" | "share" | "original";

export function useWakeLock() {
  useEffect(() => {
    let lock: WakeLockSentinel | undefined;
    const take = () => navigator.wakeLock?.request("screen").then((l) => (lock = l)).catch(() => {});
    const onVis = () => document.visibilityState === "visible" && take();
    take();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      lock?.release().catch(() => {});
    };
  }, []);
}

export async function shareTicket(p: Pass) {
  try {
    const png = await ticketImage(p);
    const file = new File([png], `${(p.title || "ticket").replace(/[^\w\- ]+/g, "").trim() || "ticket"}.png`, { type: "image/png" });
    if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: p.title });
    else Object.assign(document.createElement("a"), { href: URL.createObjectURL(file), download: file.name }).click();
  } catch {
    /* cancelled */
  }
}

/** A tiny looping HDR (HLG) white video: on HDR iPhones it's lit brighter than UI white. Used only in Plain view. */
export function LitPlate() {
  return <video className="lit-video" src={`${import.meta.env.BASE_URL}hdr/white-hlg.mp4`} autoPlay muted loop playsInline disablePictureInPicture aria-hidden />;
}

/** The card slides out of its stack before the ticket moves to the other list. */
export async function leave(id: string) {
  const el = document.querySelector<HTMLElement>(`[data-pass="${CSS.escape(id)}"]`);
  if (!el || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  await el.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateX(28px)" }], { duration: 220, easing: "cubic-bezier(0.23, 1, 0.32, 1)", fill: "forwards" }).finished.catch(() => {});
}


/** The ticket's face: head, tear line, the code in its frame, bit strip, and its two buttons. */
/** The ticket's die-cut outline, drawn to its measured size (see shapes.ts). */
function TicketOutline({ shape }: { shape: Shape }) {
  const ref = useRef<SVGSVGElement>(null);
  const [box, setBox] = useState<{ w: number; h: number; tear?: number }>();
  useLayoutEffect(() => {
    const svg = ref.current;
    const ticket = svg?.parentElement;
    if (!ticket) return;
    const measure = () => {
      const tear = ticket.querySelector<HTMLElement>(".tear");
      const w = ticket.offsetWidth, h = ticket.offsetHeight;
      const t = tear ? tear.offsetTop + tear.offsetHeight / 2 : undefined;
      setBox((b) => (b && b.w === w && b.h === h && b.tear === t ? b : { w, h, tear: t }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(ticket);
    return () => ro.disconnect();
  }, []);
  return (
    <svg ref={ref} className="t-outline" aria-hidden width={box?.w ?? 0} height={box?.h ?? 0}>
      {box && <path d={outline(shape, box.w, box.h, box.tear)} />}
    </svg>
  );
}

export function TicketFace({ pass, current, stamping, onUse, onRestore, onPlain }: {
  pass: Pass; current: boolean; stamping: boolean; onUse: () => void; onRestore: () => void; onPlain: () => void;
}) {
  const t = ticketText(pass);
  const code = pass.codes[0];
  const bytes = code ? bytesOf(code.text, code.bytes) : new TextEncoder().encode(pass.title);
  const micro = microline([pass.title, pass.date, pass.time, pass.from && `${pass.from}>${pass.to ?? ""}`, pass.seat, pass.place, t.info?.reference], code?.text ?? "");
  const source = useImageUrl(code ? undefined : pass.sourceId);
  const shape = shapeOf(pass.category);
  const kept = isKept(pass.category);
  return (
    <div className="face">
        <div className={`ticket shaped ${shape.line}${pass.usedAt || stamping ? " used" : ""}`} data-shape={pass.category}>
        <TicketOutline shape={shape} />
        <TicketHead pass={pass} />

        <div className="tear" aria-hidden>
          <i className="notch l" />
          <span className="tear-micro">{micro}</span>
          <i className="notch r" />
        </div>

        <div className="t-code fit">
          <Crop className="fit-box" loop={code && <CodeLoop text={code.text} running={current && !pass.usedAt && !stamping} />}>
            {code ? (
              <QrImage code={code} />
            ) : source ? (
              <img className="t-image" src={source} alt="" />
            ) : null}
            <AnimatePresence>
              {(pass.usedAt || stamping) && (
                <motion.div
                  className="t-postmark"
                  initial={stamping ? { opacity: 0, transform: "scale(1.35) rotate(-18deg)" } : false}
                  animate={{ opacity: 1, transform: "scale(1) rotate(0deg)" }}
                  transition={{ type: "spring", duration: 0.45, bounce: 0.25 }}
                >
                  <Postmark date={postmarkDate(pass.usedAt ?? Date.now())} place={pass.from ?? pass.place ?? (kept ? pass.title : undefined)} archived={kept} />
                </motion.div>
              )}
            </AnimatePresence>
          </Crop>
        </div>

        <footer className="t-foot">
          <div className="t-bits" dangerouslySetInnerHTML={{ __html: bitStrip(bytes) }} />
          <div className="t-serial">
            <span>{serialOf(bytes)}</span>
            <span>{code ? `${prettyFormat(code.format)} · ${bytes.length} B` : "Image"}{pass.codes.length > 1 ? ` · +${pass.codes.length - 1}` : ""}</span>
          </div>
        </footer>
      </div>
      <div className="page-actions">
        {pass.usedAt ? (
          <button className="btn line wide-flex" onClick={onRestore}>{kept ? "Back to cards" : "Back to upcoming"}</button>
        ) : kept ? (
          <button className="btn line wide-flex" onClick={onUse} disabled={stamping}>{stamping ? "Archived" : "Archive"}</button>
        ) : (
          <button className="btn solid wide-flex" onClick={onUse} disabled={stamping}>{stamping ? "Postmarked" : "Mark as used"}</button>
        )}
        <button className="btn line" onClick={onPlain} disabled={!code}>Plain</button>
      </div>
    </div>
  );
}

export function PlainView({ pass, original, onClose }: { pass: Pass; original: boolean; onClose: () => void }) {
  const code = pass.codes[0];
  const source = useImageUrl(pass.sourceId);
  return (
    <motion.div className="plain" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.12 } }} transition={{ duration: 0.18 }} onClick={onClose}>
      <LitPlate />
      {!original && code ? (
        <div className="plain-code"><CodeView code={code} /></div>
      ) : code?.cropId ? (
        <div className="plain-code"><CodeView code={code} original /></div>
      ) : (
        source && <img className="plain-img" src={source} alt="The original screenshot" />
      )}
      <p className="kicker">{original ? "As it was in the screenshot" : "Plain code · same content"} · tap to close</p>
      {original && source && code?.cropId && <img className="plain-img small" src={source} alt="" />}
    </motion.div>
  );
}

export function Details({ pass, onAction }: { pass: Pass; onAction: (a: Action) => void }) {
  const source = useImageUrl(pass.sourceId);
  const code = pass.codes[0];
  const { facts, link } = ticketFacts(pass);
  return (
    <div className="page-more">
      <h3 className="section">Details</h3>
      <dl className="facts">
        {facts.map(([k, v], i) => (
          <div key={k + i}><dt>{k}</dt><dd>{v}</dd></div>
        ))}
        {link && (
          <div><dt>Link</dt><dd><a href={link} target="_blank" rel="noreferrer">{link.replace(/^https?:\/\//, "").slice(0, 44)}…</a></dd></div>
        )}
      </dl>
      <div className="btn-row">
        <button className="btn line wide-flex" onClick={() => onAction("original")} disabled={!source && !code?.cropId}>Original</button>
      </div>
      <div className="btn-row">
        <button className="btn line" onClick={() => onAction("share")}>Share ticket</button>
        <button className="btn line" onClick={() => onAction("edit")}>Edit</button>
      </div>
    </div>
  );
}

function sameFields(a: PassFields, b: PassFields): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof PassFields>;
  for (const k of keys) if ((a[k] ?? undefined) !== (b[k] ?? undefined)) return false;
  return true;
}

function sameCodes(a: Pass["codes"], b: Pass["codes"]): boolean {
  return a.length === b.length && a.every((c, i) => c.id === b[i].id);
}

export function EditTicket({ pass, onDone, onCancel, onDeleted, flushRef }: {
  pass: Pass;
  onDone: () => void;
  onCancel: () => void;
  onDeleted: () => void;
  flushRef?: MutableRefObject<(() => Promise<boolean>) | undefined>;
}) {
  const initial = useRef({ fields: fieldsOf(pass), codes: pass.codes });
  const [fields, setFields] = useState(() => initial.current.fields);
  const [codes, setCodes] = useState(pass.codes);
  const dirty = !sameFields(initial.current.fields, fields) || !sameCodes(initial.current.codes, codes);

  const latest = useRef({ fields, codes, dirty });
  latest.current = { fields, codes, dirty };
  const finished = useRef(false);

  const saveIfDirty = async () => {
    if (finished.current || !latest.current.dirty) return false;
    finished.current = true;
    await updatePass(pass.id, { ...latest.current.fields, codes: latest.current.codes });
    return true;
  };
  if (flushRef) flushRef.current = saveIfDirty;

  return (
    <>
      <div className="bar">
        <button className="link" onClick={() => { finished.current = true; onCancel(); }}>{dirty ? "Discard" : "Cancel"}</button>
        <span className="bar-title">Edit</span>
        <button className="link strong" onClick={async () => { await saveIfDirty(); finished.current = true; onDone(); }}>Done</button>
      </div>
      <div className="scroll">
        <Fields fields={fields} onChange={setFields} />
        {codes.length > 1 && (
          <dl className="facts">
            {codes.map((c, i) => (
              <div key={c.id}>
                <dt>Code {i + 1}</dt>
                <dd className="code-row">
                  <span className="mono">{c.text.slice(0, 26)}{c.text.length > 26 ? "…" : ""}</span>
                  <button className="link" onClick={() => setCodes(codes.filter((x) => x.id !== c.id))}>Remove</button>
                </dd>
              </div>
            ))}
          </dl>
        )}
        <button className="btn line wide danger" onClick={async () => { if (confirm(`Delete “${pass.title || "this ticket"}”? This can't be undone.`)) { finished.current = true; await deletePass(pass.id); onDeleted(); } }}>
          {isKept(pass.category) ? "Delete card" : "Delete ticket"}
        </button>
      </div>
    </>
  );
}
