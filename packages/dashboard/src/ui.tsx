import {
  type CSSProperties,
  type ReactElement,
  type ReactNode,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { LINE, SOLID } from "./icons.ts";
import logo from "./logo.svg";

export type IconName = keyof typeof SOLID | keyof typeof LINE;

/** Takes its colour from the text around it. A label next to it, or on its button, says what it is. */
export function Icon({ name }: { name: IconName }) {
  if (name in LINE)
    return (
      <svg className="icon line" viewBox="0 0 24 24" aria-hidden="true">
        <path d={LINE[name as keyof typeof LINE]} />
      </svg>
    );
  const [solid, soft] = SOLID[name as keyof typeof SOLID];
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={soft} opacity={0.5} />
      <path d={solid} />
    </svg>
  );
}

/** An envelope whose flap holds a pool. */
export function Logo() {
  return <img className="logo" src={logo} alt="" width={24} height={24} />;
}

export function Brand() {
  return (
    <a href="#/" className="brand">
      <Logo />
      Sendpool
    </a>
  );
}

export function Round({
  icon,
  label,
  onClick,
}: { icon: IconName; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className="bare"
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      <Icon name={icon} />
    </button>
  );
}

/** On or off, saved the moment it is pressed. Its word is part of what can be pressed. */
export function Switch({
  label,
  on,
  onChange,
  quiet,
}: {
  label: string;
  on: boolean;
  onChange: (on: boolean) => void;
  /** Only for screen readers, where a column already says it. */
  quiet?: boolean;
}) {
  return (
    <label className="switch">
      <input
        type="checkbox"
        // biome-ignore lint/a11y/useAriaPropsForRole: a checkbox says itself whether it is on
        role="switch"
        checked={on}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className={quiet ? "sr" : undefined}>{label}</span>
    </label>
  );
}

export type MenuItem = {
  label: string;
  icon?: IconName | ReactElement;
  hint?: string;
  danger?: boolean;
  /** Set on every item of a list where one is chosen. */
  chosen?: boolean;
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
              aria-current={item.chosen || undefined}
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
              {item.chosen ? <Icon name="check" /> : null}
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
      <header>
        {mark}
        <h2>{title}</h2>
        <Round icon="x" label="Close" onClick={onClose} />
      </header>
      <div className="body">{children}</div>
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
      <Icon name={bad ? "warn" : "done"} />
      <span>{text}</span>
      {/* Good news leaves by itself, and could not be clicked behind a dialog. */}
      {bad ? <Round icon="x" label="Dismiss" onClick={onClose} /> : null}
    </div>,
    (bad && document.querySelector("dialog[open]")) || document.body,
  );
}

/** The strip at the top of every page: where you are, then what you can do there. */
export function Bar({
  title,
  count,
  back,
  mark,
  children,
}: {
  title: ReactNode;
  /** How many there are, in words. */
  count?: string;
  back?: [string, string];
  /** What says how this one is doing. */
  mark?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="bar">
      {back ? (
        <a className="crumb" href={back[1]} aria-label={`Back to ${back[0]}`}>
          <Icon name="back" />
          <span>{back[0]}</span>
        </a>
      ) : null}
      <h1>{title}</h1>
      {count ? <small>{count}</small> : null}
      {mark}
      {children ? <div className="does">{children}</div> : null}
    </header>
  );
}

/** What a page says when it has nothing to list. */
export function Empty({
  title,
  children,
}: { title?: string; children?: ReactNode }) {
  return (
    <div className="empty">
      {title ? <h2>{title}</h2> : null}
      {children}
    </div>
  );
}

/** One line of a details list. With `copy` its value is an id, and a button copies it. */
export function Fact({
  name,
  copy,
  run,
  children,
}: {
  name: string;
  copy?: string;
  run?: (task: () => Promise<unknown>, done?: string) => Promise<boolean>;
  children?: ReactNode;
}) {
  return (
    <div>
      <dt>{name}</dt>
      <dd>
        {copy ? <code title={copy}>{copy}</code> : children}
        {copy ? (
          <Round
            icon="copy"
            label={`Copy the ${name}`}
            onClick={() =>
              run?.(() => navigator.clipboard.writeText(copy), `${name} copied`)
            }
          />
        ) : null}
      </dd>
    </div>
  );
}

/** Follows a media query, for what CSS alone can't rearrange. */
export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (change) => {
      const media = matchMedia(query);
      media.addEventListener("change", change);
      return () => media.removeEventListener("change", change);
    },
    () => matchMedia(query).matches,
  );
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
export const when = (value: string) =>
  new Date(value).toLocaleString("en", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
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
    hourCycle: "h23",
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
