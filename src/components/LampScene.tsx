import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { m as motion, useReducedMotion, useSpring, useTransform } from "framer-motion";
import { ArrowRight, X } from "lucide-react";
import "./LampScene.css";

export type LampVariant = "signin" | "register";

export interface LampPalette {
  light: string;
  core: string;
  glow: string;
  accent: string;
}

const LAMP_PALETTES: Record<LampVariant, LampPalette> = {
  signin: { light: "#FFD27A", core: "#FFF1C9", glow: "#F5B700", accent: "#F6C98D" },   // warm gold
  register: { light: "#5EEAD4", core: "#E6FFFA", glow: "#14B8A6", accent: "#7DF0DC" }, // emerald / teal
};

const LAMP_LIGHT_PALETTES: Record<LampVariant, LampPalette & { deep: string; focus: string }> = {
  signin: {
    light: "#FFD84D",
    core: "#FFF8CD",
    glow: "#FFC400",
    accent: "#86501F",
    deep: "#FFC400",
    focus: "#B45309",
  },
  register: {
    light: "#2DD4BF",
    core: "#CCFBF1",
    glow: "#14B8A6",
    accent: "#0F766E",
    deep: "#0D9488",
    focus: "#0D9488",
  },
};

export interface LampBottomPrompt {
  text: string;
  linkLabel: string;
  href: string;
  onClick?: (event: MouseEvent<HTMLAnchorElement>) => void;
}

export interface LampSceneProps {
  variant?: LampVariant;
  heading?: ReactNode;
  ctaLabel?: string;
  captionOff?: string;
  captionOn?: string;
  bottomPrompt?: LampBottomPrompt;
  children: ReactNode;
  defaultOn?: boolean;
  /** Keep children mounted in a transparent wrapper when the lamp experience is disabled */
  enabled?: boolean;
  /** Optional close callback used when rendered inside a full-screen modal/drawer */
  onClose?: () => void;
  /** Optional state notification when the lamp toggles */
  onToggle?: (nextOn: boolean) => void;
}

const DEFAULT_COPY: Record<LampVariant, { heading: string; ctaLabel: string; bottomPrompt: LampBottomPrompt }> = {
  signin: {
    heading: "Sign in to Mentaura",
    ctaLabel: "Show sign-in form",
    bottomPrompt: {
      text: "New to Mentaura?",
      linkLabel: "Create an account",
      href: "/auth",
    },
  },
  register: {
    heading: "Register as an expert on Mentaura",
    ctaLabel: "Show registration form",
    bottomPrompt: {
      text: "Already have an account?",
      linkLabel: "Sign in",
      href: "/login",
    },
  },
};

function hexToRgbTriplet(hex: string): string {
  const clean = hex.replace("#", "").trim();
  const full = clean.length === 3
    ? clean.split("").map((char) => char + char).join("")
    : clean;
  const parsed = Number.parseInt(full, 16);
  if (Number.isNaN(parsed)) return "255 210 122";
  const r = (parsed >> 16) & 255;
  const g = (parsed >> 8) & 255;
  const b = parsed & 255;
  return `${r} ${g} ${b}`;
}

export function LampScene({
  variant = "signin",
  heading,
  ctaLabel,
  captionOff = "Pull or tap the cord to switch on",
  captionOn = "Pull or tap the cord to switch off",
  bottomPrompt,
  children,
  defaultOn = false,
  enabled = true,
  onClose,
  onToggle,
}: LampSceneProps) {
  const [on, setOn] = useState(defaultOn);
  const [pulling, setPulling] = useState(false);
  const prefersReducedMotion = useReducedMotion();
  const formId = useId();
  const sceneRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLDivElement>(null);
  const pullRef = useRef<HTMLButtonElement>(null);
  const ready = useRef(false);
  const pendingFormFocus = useRef(false);
  const didMountToggle = useRef(false);
  const onToggleRef = useRef(onToggle);
  const lastPointerUpRef = useRef(0);
  const gesture = useRef<{ id: number; x: number; y: number; distance: number } | null>(null);
  const pull = useSpring(0, { stiffness: 200, damping: 20 });
  const cordLength = useTransform(pull, (offset) => `calc(var(--lamp-cord-length) + ${offset}px)`);

  const defaults = DEFAULT_COPY[variant];
  const resolvedHeading = heading ?? defaults.heading;
  const resolvedCtaLabel = ctaLabel ?? defaults.ctaLabel;
  const resolvedPrompt = bottomPrompt ?? defaults.bottomPrompt;

  const palette = LAMP_PALETTES[variant];
  const lightPalette = LAMP_LIGHT_PALETTES[variant];

  const paletteVars = enabled
    ? ({
        "--lamp-light": palette.light,
        "--lamp-core": palette.core,
        "--lamp-glow": palette.glow,
        "--lamp-accent": palette.accent,
        "--lamp-light-rgb": hexToRgbTriplet(palette.light),
        "--lamp-core-rgb": hexToRgbTriplet(palette.core),
        "--lamp-glow-rgb": hexToRgbTriplet(palette.glow),
        "--lamp-accent-rgb": hexToRgbTriplet(palette.accent),
        "--lamp-lm-light": lightPalette.light,
        "--lamp-lm-core": lightPalette.core,
        "--lamp-lm-glow": lightPalette.glow,
        "--lamp-lm-deep": lightPalette.deep,
        "--lamp-lm-accent": lightPalette.accent,
        "--lamp-lm-focus": lightPalette.focus,
        "--lamp-lm-light-rgb": hexToRgbTriplet(lightPalette.light),
        "--lamp-lm-core-rgb": hexToRgbTriplet(lightPalette.core),
        "--lamp-lm-glow-rgb": hexToRgbTriplet(lightPalette.glow),
        "--lamp-lm-deep-rgb": hexToRgbTriplet(lightPalette.deep),
      } as CSSProperties)
    : undefined;

  useEffect(() => {
    onToggleRef.current = onToggle;
  }, [onToggle]);

  useEffect(() => {
    if (!didMountToggle.current) {
      didMountToggle.current = true;
      return;
    }
    onToggleRef.current?.(on);
  }, [on]);

  useEffect(() => {
    if (enabled && on && pendingFormFocus.current) {
      pendingFormFocus.current = false;
      formRef.current?.focus({ preventScroll: true });
    }
  }, [enabled, on]);

  useLayoutEffect(() => {
    // React applies the existing email autofocus before the first layout effect.
    if (enabled && !on && formRef.current?.contains(document.activeElement)) {
      sceneRef.current?.focus({ preventScroll: true });
    }
    ready.current = true;
    return () => {
      ready.current = false;
    };
  }, [enabled, on]);

  function revealForm() {
    if (enabled && ready.current) {
      setOn(true);
    }
  }

  function isMotionReduced() {
    return Boolean(prefersReducedMotion) || (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }

  function releaseCord(extension: number) {
    if (isMotionReduced()) {
      pull.jump(0);
    } else {
      pull.jump(extension);
      pull.set(0);
    }
  }

  function toggleLamp(extension = 26, moveFocusToForm = false) {
    const next = !on;
    if (!next && formRef.current?.contains(document.activeElement)) {
      pullRef.current?.focus({ preventScroll: true });
    }
    pendingFormFocus.current = next && moveFocusToForm;
    setOn(next);
    releaseCord(extension);
  }

  function startPull(event: PointerEvent<HTMLButtonElement>) {
    if (!event.isPrimary || event.button !== 0 || gesture.current) return;
    gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY, distance: 0 };
    setPulling(true);
    event.currentTarget.setPointerCapture(event.pointerId);
    pull.jump(0);
  }

  function trackPull(event: PointerEvent<HTMLButtonElement>) {
    const active = gesture.current;
    if (active?.id !== event.pointerId) return;
    const deltaY = event.clientY - active.y;
    active.distance = Math.max(active.distance, Math.hypot(event.clientX - active.x, deltaY));
    const extension = Math.min(60, Math.max(0, deltaY));
    pull.jump(extension);
    return extension;
  }

  function finishPull(event: PointerEvent<HTMLButtonElement>) {
    const extension = trackPull(event);
    if (extension === undefined || !gesture.current) return;
    const tapped = gesture.current.distance < 5;
    gesture.current = null;
    setPulling(false);
    lastPointerUpRef.current = performance.now();
    if (tapped) {
      toggleLamp(26);
    } else if (extension > 20) {
      toggleLamp(extension);
    } else {
      releaseCord(extension);
    }
  }

  function cancelPull(event: PointerEvent<HTMLButtonElement>) {
    if (gesture.current?.id !== event.pointerId) return;
    gesture.current = null;
    setPulling(false);
    releaseCord(pull.get());
  }

  function handleSceneKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!enabled || on || event.key !== "Tab") return;
    const root = sceneRef.current;
    const hiddenForm = formRef.current;
    if (!root) return;
    const visibleControls = Array.from(
      root.querySelectorAll<HTMLElement>(
        'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]'
      )
    ).filter(
      (el) =>
        el.tabIndex >= 0 &&
        el.getClientRects().length > 0 &&
        (!hiddenForm || !hiddenForm.contains(el))
    );
    if (visibleControls.length === 0) return;
    const currentIndex = visibleControls.indexOf(document.activeElement as HTMLElement);
    if (event.shiftKey) {
      if (currentIndex > 0) {
        event.preventDefault();
        event.stopPropagation();
        visibleControls[currentIndex - 1].focus();
      } else if (onClose) {
        event.preventDefault();
        event.stopPropagation();
        visibleControls[visibleControls.length - 1].focus();
      }
    } else if (currentIndex === -1) {
      event.preventDefault();
      event.stopPropagation();
      visibleControls[0].focus();
    } else if (currentIndex < visibleControls.length - 1) {
      event.preventDefault();
      event.stopPropagation();
      visibleControls[currentIndex + 1].focus();
    } else if (onClose) {
      event.preventDefault();
      event.stopPropagation();
      visibleControls[0].focus();
    }
  }

  return (
    <div
      ref={sceneRef}
      className={enabled ? "lamp-scene" : "contents"}
      style={paletteVars}
      tabIndex={enabled ? -1 : undefined}
      data-lamp-variant={enabled ? variant : undefined}
      data-lamp-on={enabled ? on : undefined}
      onKeyDown={handleSceneKeyDown}
    >
      {enabled && <span className="lamp-scene__ambient" aria-hidden="true" />}
      {enabled && onClose && !on && (
        <button
          type="button"
          className="lamp-scene__close"
          onClick={onClose}
          aria-label="Close"
          title="Close"
        >
          <X aria-hidden="true" size={18} />
        </button>
      )}
      {enabled && (
        <figure className="lamp-scene__figure">
          <div className="lamp-scene__lamp">
            <span className="lamp-scene__floor-glow" aria-hidden="true" />
            <span className="lamp-scene__cone" aria-hidden="true" />
            <span className="lamp-scene__pole" aria-hidden="true" />
            <span className="lamp-scene__glow" aria-hidden="true" />
            <span className="lamp-scene__shade" aria-hidden="true" />
            <span className="lamp-scene__base" aria-hidden="true" />
            <motion.span className="lamp-scene__cord" style={{ height: cordLength }} aria-hidden="true" />
            <motion.button
              ref={pullRef}
              type="button"
              className="lamp-scene__pull"
              style={{ height: cordLength }}
              data-pulling={pulling || undefined}
              aria-label="Toggle lamp"
              aria-pressed={on}
              aria-controls={formId}
              onPointerDown={startPull}
              onPointerMove={trackPull}
              onPointerUp={finishPull}
              onPointerCancel={cancelPull}
              onLostPointerCapture={cancelPull}
              onClick={(event) => {
                // Pointer taps/drags are handled on pointerup; suppress the follow-up synthetic click.
                if (performance.now() - lastPointerUpRef.current < 120) return;
                if (event.detail === 0 || !gesture.current) toggleLamp(26);
              }}
            >
              <span className="lamp-scene__bead" aria-hidden="true" />
            </motion.button>
          </div>
          <figcaption className="lamp-scene__hint">{on ? captionOn : captionOff}</figcaption>
        </figure>
      )}
      <div className={enabled ? "lamp-scene__right" : "contents"}>
        {enabled && (
          <div className="lamp-scene__intro" aria-hidden={on}>
            <h1>{resolvedHeading}</h1>
            <button
              type="button"
              className="lamp-scene__show"
              aria-controls={formId}
              tabIndex={on ? -1 : undefined}
              onClick={() => toggleLamp(26, true)}
            >
              <span>{resolvedCtaLabel}</span>
              <ArrowRight aria-hidden="true" size={20} strokeWidth={1.7} />
            </button>
          </div>
        )}
        <div
          ref={formRef}
          id={formId}
          tabIndex={enabled ? -1 : undefined}
          className={enabled ? "lamp-scene__form" : "contents"}
          aria-hidden={enabled ? !on : undefined}
          onFocusCapture={revealForm}
          onInputCapture={revealForm}
          onAnimationStart={(event) => {
            if (event.animationName === "lamp-autofill-detected") revealForm();
          }}
        >
          {children}
        </div>
      </div>
      {enabled && (
        <p className="lamp-scene__bottom">
          <span>{resolvedPrompt.text}</span>{" "}
          <a
            href={resolvedPrompt.href}
            onClick={(event) => {
              if (resolvedPrompt.onClick) {
                event.preventDefault();
                resolvedPrompt.onClick(event);
              }
            }}
          >
            {resolvedPrompt.linkLabel}
          </a>
        </p>
      )}
    </div>
  );
}
