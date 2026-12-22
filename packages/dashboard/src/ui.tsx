import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { markFor } from "./marks.ts";

/* Icons share one 24px grid and one stroke, and take their colour from text. */
const PATHS = {
  arrow: "M6 18 18 6M9 6h9v9",
  back: "m14 6-6 6 6 6",
  ban: "M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17zM6 6l12 12",
  bell: "M6 16.5V11a6 6 0 1 1 12 0v5.5l1.5 1.5h-15zM10 21h4",
  calendar:
    "M4 6.5h16v13H4zM4 10.5h16M8 4v4M16 4v4M8 14h.01M12 14h.01M16 14h.01",
  check: "m5 12.5 4.5 4.5L19 7.5",
  chevron: "m5 9 7 7 7-7",
  clock: "M12 21a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM12 9v4l2.5 2M10 2.5h4",
  copy: "M9 9h11v11H9zM15 9V4H4v11h5",
  download:
    "M12 4v11m-4.5-4L12 15.5 16.5 11M4.5 16v2.5a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V16",
  expand: "M14 4h6v6M20 4l-6.5 6.5M10 20H4v-6M4 20l6.5-6.5",
  hook: "M13 3 5.5 13.5H12L11 21l7.5-10.5H12z",
  mail: "M3.5 6h17v12.5h-17zM4 6.5l8 6.5 8-6.5",
  plus: "M12 5v14M5 12h14",
  power: "M12 3.5V12M7 6.5a8 8 0 1 0 10 0",
  refresh: "M5.5 8.5A8 8 0 1 0 12 5H8.5M11 2 8 5l3 3",
  route:
    "M6 8.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM18 20.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM6 8.5V13a5 5 0 0 0 5 5h4.5M8.5 6H20m-3-3 3 3-3 3",
  save: "M4.5 4.5h12l3 3v12h-15zM8 4.5v5h7v-5M7.5 19.5v-6h9v6",
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM17 17l3.5 3.5",
  server: "M4 4.5h16v6H4zM4 13.5h16v6H4zM7.5 7.5h.01M7.5 16.5h.01",
  send: "m4 11.5 16-7-6.5 16-2.5-6.5zM11 14l4-4",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11.5h4M10.5 15h3",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20c.8-3.6 3.8-5.5 7.5-5.5s6.7 1.9 7.5 5.5",
  x: "M6 6l12 12M18 6 6 18",
} as const;

export type IconName = keyof typeof PATHS | "dots" | "grid";

export function Icon({ name }: { name: IconName }) {
  const dots =
    name === "dots"
      ? [4.5, 12, 19.5].map((x) => [x, 12, 2.1])
      : name === "grid"
        ? [7, 17].flatMap((x) => [7, 17].map((y) => [x, y, 2.6]))
        : null;
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      {dots ? (
        dots.map(([x, y, r]) => (
          <circle key={`${x}-${y}`} cx={x} cy={y} r={r} />
        ))
      ) : (
        <path d={PATHS[name as keyof typeof PATHS]} />
      )}
    </svg>
  );
}

/** Many providers in, one route out. */
export function Logo() {
  return (
    <svg className="logo" viewBox="0 0 56 48" aria-hidden="true">
      <path d="M8 8c16 0 14 16 40 16M8 24h40M8 40c16 0 14-16 40-16" />
      <circle cx="8" cy="8" r="6.5" />
      <circle cx="8" cy="24" r="6.5" />
      <circle cx="8" cy="40" r="6.5" />
      <circle cx="47" cy="24" r="8" />
    </svg>
  );
}

/** The service's own mark where one is freely licensed, otherwise its initial. */
export function Avatar({ name, seed }: { name: string; seed: string }) {
  const mark = markFor(seed);
  return (
    <span className="tile" aria-hidden="true">
      {mark ? (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d={mark} />
        </svg>
      ) : seed === "smtp" ? (
        <Icon name="mail" />
      ) : (
        (name.trim()[0] ?? "?").toUpperCase()
      )}
    </span>
  );
}

export function Round({
  icon,
  label,
  onClick,
  outline,
}: {
  icon: IconName;
  label: string;
  onClick?: () => void;
  outline?: boolean;
}) {
  return (
    <button
      type="button"
      className={outline ? "round outline" : "round"}
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      <Icon name={icon} />
    </button>
  );
}

export type MenuItem = {
  label: string;
  icon?: IconName;
  hint?: string;
  danger?: boolean;
  onSelect: () => void;
};

export function Menu({
  label,
  className,
  trigger,
  items,
  children,
}: {
  label: string;
  className: string;
  trigger: ReactNode;
  items?: MenuItem[];
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<CSSProperties>({});
  const root = useRef<HTMLDivElement>(null);
  const toggle = () => {
    const box = root.current?.getBoundingClientRect();
    if (box) {
      // Fixed, so a scrolling list never clips it.
      const below = innerHeight - box.bottom;
      setPlace({
        // A menu is up to 320px wide, so near the left edge it opens rightwards.
        ...(box.right > 336
          ? { right: Math.max(8, document.body.clientWidth - box.right) }
          : { left: Math.max(8, Math.min(box.left, innerWidth - 328)) }),
        ...(below > 260
          ? { top: box.bottom + 8, maxHeight: below - 20 }
          : { bottom: innerHeight - box.top + 8, maxHeight: box.top - 20 }),
      });
    }
    setOpen(!open);
  };
  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      root.current?.querySelector("button")?.focus();
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", onKey);
    document.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("scroll", close, true);
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <div
      className="menu"
      ref={root}
      onBlur={(event) => {
        if (event.relatedTarget && !root.current?.contains(event.relatedTarget))
          setOpen(false);
      }}
    >
      <button
        type="button"
        className={className}
        aria-label={label}
        aria-expanded={open}
        onClick={toggle}
      >
        {trigger}
      </button>
      {open ? (
        <div className="popover" style={place}>
          {items?.map((item) => (
            <button
              type="button"
              key={item.label}
              className={item.danger ? "danger" : undefined}
              onClick={() => {
                setOpen(false);
                root.current?.querySelector("button")?.focus();
                item.onSelect();
              }}
            >
              {item.icon ? <Icon name={item.icon} /> : null}
              <span>{item.label}</span>
              {item.hint ? <small>{item.hint}</small> : null}
            </button>
          ))}
          {children}
        </div>
      ) : null}
    </div>
  );
}

/** When the focused control is gone, the keyboard continues from the page. */
export const keepFocus = () =>
  requestAnimationFrame(() => {
    if (document.activeElement === document.body)
      document.querySelector("main")?.focus();
  });

export function Dialog({
  title,
  onClose,
  children,
  size,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  size?: "wide" | "drawer";
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    const opener = document.activeElement;
    dialog?.showModal();
    dialog?.querySelector<HTMLElement>("input[type=search]")?.focus();
    return () => {
      dialog?.close();
      // The dialog leaves the page before it can hand focus back itself.
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
      keepFocus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={size}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="dialog-body">
        <header>
          <h2>{title}</h2>
          <Round icon="x" label="Close" onClick={onClose} />
        </header>
        {children}
      </div>
    </dialog>
  );
}

/**
 * Good news floats above everything, so it outlives the dialog that caused it.
 * An error goes inside the open dialog, where it can be dismissed.
 */
export function Toast({
  text,
  bad,
  onClose,
}: { text: string; bad: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  // Each message is its own element (keyed by the caller), so it is shown once
  // and the browser hides it when it is removed.
  useEffect(() => {
    if (!bad) ref.current?.showPopover();
  }, [bad]);
  return createPortal(
    <div
      ref={ref}
      popover={bad ? undefined : "manual"}
      className={bad ? "toast bad" : "toast"}
      role={bad ? "alert" : "status"}
    >
      <Icon name={bad ? "bell" : "check"} />
      <span>{text}</span>
      {/* Good news leaves by itself, and could not be clicked behind a dialog. */}
      {bad ? (
        <button type="button" aria-label="Dismiss" onClick={onClose}>
          <Icon name="x" />
        </button>
      ) : null}
    </div>,
    (bad && document.querySelector("dialog[open]")) || document.body,
  );
}

/** The strip at the top of every page. */
export function Bar({
  title,
  back,
  children,
}: { title: ReactNode; back?: [string, string]; children?: ReactNode }) {
  return (
    <header className="bar">
      {back ? (
        <a className="crumb" href={back[1]}>
          <Icon name="back" />
          {back[0]}
        </a>
      ) : null}
      <h1>{title}</h1>
      {children}
    </header>
  );
}

export function Figure({
  label,
  value,
  tone,
  children,
}: {
  label: string;
  value: string;
  tone?: string;
  children?: ReactNode;
}) {
  return (
    <div className="figure">
      <h3>{label}</h3>
      <p className={tone ? `value ${tone}` : "value"}>{value}</p>
      <div className="note">{children}</div>
    </div>
  );
}

export function Field({
  label,
  hint,
  full,
  children,
}: {
  label: string;
  hint?: ReactNode;
  full?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={full ? "field full" : "field"}>
      {/* biome-ignore lint/a11y/noLabelWithoutControl: the control is always passed as children */}
      <label>
        <span>{label}</span>
        {children}
      </label>
      {hint ? <p className="hint">{hint}</p> : null}
    </div>
  );
}

const compact = new Intl.NumberFormat("en", {
  notation: "compact",
  maximumFractionDigits: 1,
});
export const ago = (value: string) => {
  const minutes = Math.round((Date.now() - Date.parse(value)) / 60_000);
  if (minutes < 1) return "Now";
  if (minutes < 60) return `${minutes}m ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h ago`;
  return `${Math.floor(minutes / 1440)}d ago`;
};
export const clock = (value: string | null) =>
  new Date(value ?? "").toLocaleTimeString("en", {
    hour: "2-digit",
    minute: "2-digit",
  });
export const short = (value: number) => compact.format(value);
export const full = (value: number) => value.toLocaleString("en");
export const usd = (value: number) =>
  value.toLocaleString("en", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: Math.abs(value) < 1 && value !== 0 ? 4 : 2,
  });

export function text(value: FormDataEntryValue | null): string {
  return value?.toString().trim() ?? "";
}
export function numberOrNull(value: FormDataEntryValue | null): number | null {
  const raw = text(value);
  return raw ? Number(raw) : null;
}
