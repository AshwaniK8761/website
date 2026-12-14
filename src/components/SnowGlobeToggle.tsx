import { useLayoutEffect, useRef } from "react";
import {
  drawSnowGlobeLandscape,
  SNOW_GLOBE_HEIGHT,
  SNOW_GLOBE_WIDTH,
  type SnowGlobePhase,
} from "./SnowGlobeLandscape";
import "./SnowGlobeToggle.css";

function SnowGlobeScene({ phase }: { phase: SnowGlobePhase }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useLayoutEffect(() => {
    const context = canvasRef.current?.getContext("2d");
    if (context) drawSnowGlobeLandscape(context, phase);
  }, [phase]);

  return (
    <canvas
      ref={canvasRef}
      className={`snow-globe-toggle__scene snow-globe-toggle__scene--${phase}`}
      width={SNOW_GLOBE_WIDTH}
      height={SNOW_GLOBE_HEIGHT}
    />
  );
}

interface SnowGlobeToggleProps {
  theme: "light" | "dark";
  onToggle: () => void;
}

export function SnowGlobeToggle({ theme, onToggle }: SnowGlobeToggleProps) {
  const isDark = theme === "dark";

  return (
    <button
      type="button"
      role="switch"
      aria-label="Dark mode"
      aria-checked={isDark}
      title={isDark ? "Switch to light mode" : "Switch to dark mode"}
      className="snow-globe-toggle"
      data-theme={theme}
      onClick={onToggle}
    >
      <span className="snow-globe-toggle__bezel" aria-hidden="true">
        <span className="snow-globe-toggle__track">
          <SnowGlobeScene phase="day" />
          <SnowGlobeScene phase="dusk" />
          <SnowGlobeScene phase="night" />
          <span className="snow-globe-toggle__roller">
            <span className="snow-globe-toggle__lens" />
          </span>
        </span>
      </span>
    </button>
  );
}
