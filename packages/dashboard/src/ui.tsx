import {
  type CSSProperties,
  type ReactElement,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import logo from "./logo.svg";

/* Icons share one 24px grid and one stroke, and take their colour from text. */
const PATHS = {
  back: "m14 6-6 6 6 6",
  ban: "M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0ZM5.7 5.7L18.3 18.3",
  bell: "M6 16.5V11a6 6 0 1 1 12 0v5.5l1.5 1.5h-15zM10 21h4",
  book: "M3.5 5H9q3 0 3 3v11.5q0-2-2.5-2h-6zM20.5 5H15q-3 0-3 3v11.5q0-2 2.5-2h6z",
  check: "M4 12.5L9.5 18L20 6.5",
  chevron: "m5 9 7 7 7-7",
  code: "m8 7-5 5 5 5M16 7l5 5-5 5",
  coin: "M3.5 12a8.5 8.5 0 1 0 17 0a8.5 8.5 0 1 0-17 0ZM14.8 9.2c-.6-1-1.6-1.4-2.8-1.4-1.5 0-2.8.7-2.8 2 0 2.9 5.7 1.4 5.7 4.3 0 1.3-1.3 2.1-2.9 2.1-1.3 0-2.4-.5-3-1.6M12 6v1.8M12 16.2V18",
  copy: "M3 3H15V15H3ZM9 15V21H21V9H15",
  download:
    "M12 4v11m-4.5-4L12 15.5 16.5 11M4.5 16v2.5a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V16",
  flask:
    "M9 3H15M10 3V9.5L4.7 18.4Q3.5 21 6.3 21H17.7Q20.5 21 19.3 18.4L14 9.5V3M7.5 15H16.5",
  hook: "M13 2L4 14H11L10 22L20 9.5H13Z",
  menu: "M4 7h16M4 12h16M4 17h10",
  mail: "M3.5 6h17v12.5h-17zM4 6.5l8 6.5 8-6.5",
  plus: "M12 5V19M5 12H19",
  power: "M12 3.5V12M7 6.5a8 8 0 1 0 10 0",
  refresh: "M5.5 8.5A8 8 0 1 0 12 5H8.5M11 2 8 5l3 3",
  route:
    "M4 5a2 2 0 1 0 4 0a2 2 0 1 0-4 0ZM16 19a2 2 0 1 0 4 0a2 2 0 1 0-4 0ZM8 5H20M17 2L20 5L17 8M6 7V15Q6 19 10 19H16",
  send: "M21 3L3 10L10.5 13.5L14 21ZM21 3L10.5 13.5",
  server: "M3 4H21V11H3ZM3 13H21V20H3ZM7 7.5H11M7 16.5H11",
  sliders:
    "M4 7h9M17 7h3M4 17h3M11 17h9M13 7a2 2 0 1 0 4 0a2 2 0 1 0-4 0ZM7 17a2 2 0 1 0 4 0a2 2 0 1 0-4 0Z",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11.5h4M10.5 15h3",
  user: "M8 8a4 4 0 1 0 8 0a4 4 0 1 0-8 0ZM4.5 20.5C5 12.8 19 12.8 19.5 20.5",
  x: "M6 6l12 12M18 6 6 18",
} as const;

export type IconName = keyof typeof PATHS | "dots" | "grid";

export function Icon({ name }: { name: IconName }) {
  const dots =
    name === "dots"
      ? [4.5, 12, 19.5].map((x) => [x, 12, 2.1])
      : name === "grid"
        ? [7, 17].flatMap((x) => [7, 17].map((y) => [x, y, 3]))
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

/** An envelope whose flap holds a pool, drawn in the digits of the background. */
export function Logo() {
  return <img className="logo" src={logo} alt="" width={44} height={33} />;
}

export function Round({
  icon,
  label,
  onClick,
}: { icon: IconName; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className="round"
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
  icon?: IconName | ReactElement;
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
  const list = useRef<HTMLDivElement>(null);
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
    // In the top layer nothing it opens from can clip it.
    list.current?.showPopover();
    const close = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // One press closes this list, not the menu it sits in as well.
      event.preventDefault();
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
        <div ref={list} popover="manual" className="popover" style={place}>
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
              {typeof item.icon === "string" ? (
                <Icon name={item.icon} />
              ) : (
                item.icon
              )}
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
      document.querySelector("main")?.focus({ preventScroll: true });
  });

export function Dialog({
  title,
  mark,
  onClose,
  children,
  size,
}: {
  title: string;
  mark?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  size?: "wide";
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    const opener = document.activeElement;
    dialog?.showModal();
    dialog
      ?.querySelector<HTMLElement>("input[type=search], [data-first]")
      ?.focus();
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
      <div className="glass">
        <header>
          {mark}
          <h2>{title}</h2>
          <Round icon="x" label="Close" onClick={onClose} />
        </header>
        <div className="well">{children}</div>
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
    ref.current?.showPopover();
  }, []);
  return createPortal(
    <div
      ref={ref}
      popover="manual"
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
        <a
          className="round button"
          href={back[1]}
          aria-label={`Back to ${back[0]}`}
          title={back[0]}
        >
          <Icon name="back" />
        </a>
      ) : null}
      <h1>{title}</h1>
      {children}
    </header>
  );
}

/** What a page says when it has nothing to list, over the digit field. */
export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

export function Field({
  label,
  hint,
  link,
  full,
  children,
}: {
  label: string;
  hint?: ReactNode;
  /** Sits across from the label. */
  link?: ReactNode;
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
      {link}
      {hint ? <p className="hint">{hint}</p> : null}
    </div>
  );
}

/** One part of the address. A broken one is used as it stands. */
export function decode(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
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
    // One email can cost a hundredth of a cent, or less.
    maximumFractionDigits:
      value === 0 || Math.abs(value) >= 1 ? 2 : Math.abs(value) < 0.01 ? 6 : 4,
  });

export function text(value: FormDataEntryValue | null): string {
  return value?.toString().trim() ?? "";
}
export function numberOrNull(value: FormDataEntryValue | null): number | null {
  const raw = text(value);
  return raw ? Number(raw) : null;
}
