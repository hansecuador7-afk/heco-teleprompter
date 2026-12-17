import { useMemo, type CSSProperties } from 'react';
import { FONTS, PROMPTER_PRESETS, type PrompterStyle, type TextAlign } from '../lib/settings';
import { formatReading, readingSeconds, countWords } from '../lib/text';
import type { Scroller } from '../hooks/useScroller';
import { Icon } from './Icons';
import { Field, Range, Segmented } from './ui';

/** Superficie de lectura: el texto se desplaza por transform dentro de un contenedor fijo. */
export function PrompterSurface({
  content,
  style,
  mirror,
  scroller,
  className = '',
  overlay,
  overlayStyle,
}: {
  content: string;
  style: PrompterStyle;
  mirror: boolean;
  scroller: Scroller;
  className?: string;
  overlay?: boolean;
  overlayStyle?: CSSProperties;
}) {
  const paragraphs = useMemo(() => content.split('\n'), [content]);

  const textStyle: CSSProperties = {
    fontFamily: FONTS[style.font].stack,
    fontSize: `${style.fontSize}px`,
    fontWeight: style.fontWeight,
    lineHeight: style.lineHeight,
    color: style.textColor,
    textAlign: style.align as TextAlign,
    width: `${style.width}%`,
    transform: mirror ? 'scaleX(-1)' : undefined,
  };

  return (
    <div
      ref={scroller.containerRef}
      className={`prompter ${overlay ? 'prompter-overlay' : ''} ${className}`}
      style={{
        background: overlay ? overlayStyle?.background : style.bgColor,
        paddingLeft: `${style.margin}px`,
        paddingRight: `${style.margin}px`,
      }}
    >
      <div className="prompter-guide" style={{ top: `${style.readPosition * 100}%` }} aria-hidden="true" />
      <div ref={scroller.trackRef} className="prompter-track">
        <div ref={scroller.textRef} className="prompter-text" style={textStyle}>
          {paragraphs.map((line, i) =>
            line.trim() ? (
              <p key={i} style={{ margin: `0 0 ${style.paragraphGap}px` }}>
                {line}
              </p>
            ) : (
              <div key={i} style={{ height: `${Math.max(0, style.paragraphGap)}px` }} />
            ),
          )}
        </div>
      </div>
    </div>
  );
}

export function PrompterControls({
  scroller,
  speed,
  onSpeed,
  content,
  compact = false,
}: {
  scroller: Scroller;
  speed: number;
  onSpeed: (v: number) => void;
  content: string;
  compact?: boolean;
}) {
  const remaining = readingSeconds(content) * (1 - scroller.progress / 100);
  const hasText = content.trim().length > 0;

  return (
    <div className={`prompter-controls ${compact ? 'compact' : ''}`}>
      <div className="transport">
        <button className="btn btn-icon" onClick={scroller.reset} aria-label="Reiniciar (R)" title="Reiniciar (R)">
          <Icon name="restart" />
        </button>
        <button className="btn btn-icon" onClick={() => scroller.jumpBy(-160)} aria-label="Retroceder (←)" title="Retroceder (←)">
          <Icon name="back" />
        </button>
        <button
          className="btn btn-primary btn-xl"
          onClick={scroller.toggle}
          disabled={!hasText}
          aria-label={scroller.playing ? 'Pausar (Espacio)' : 'Iniciar (Espacio)'}
          title="Espacio"
        >
          <Icon name={scroller.playing ? 'pause' : 'play'} size={26} />
        </button>
        <button className="btn btn-icon" onClick={() => scroller.jumpBy(160)} aria-label="Avanzar (→)" title="Avanzar (→)">
          <Icon name="forward" />
        </button>
      </div>

      <div className="speed-row">
        <button className="btn btn-icon btn-ghost" onClick={() => onSpeed(Math.max(1, speed - 5))} aria-label="Disminuir velocidad (↓)">
          −
        </button>
        <input
          type="range"
          className="range"
          min={1}
          max={100}
          value={speed}
          aria-label="Velocidad"
          onChange={(e) => onSpeed(Number(e.target.value))}
        />
        <button className="btn btn-icon btn-ghost" onClick={() => onSpeed(Math.min(100, speed + 5))} aria-label="Aumentar velocidad (↑)">
          +
        </button>
        <output className="speed-value">{speed}</output>
      </div>

      <div className="progress-row">
        <div
          className="progress"
          role="slider"
          aria-label="Posición en el guion"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(scroller.progress)}
          tabIndex={0}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            scroller.seek((e.clientX - r.left) / r.width);
          }}
        >
          <span style={{ width: `${scroller.progress}%` }} />
        </div>
        <span className="progress-text">
          {Math.round(scroller.progress)}% · {hasText ? `faltan ${formatReading(Math.ceil(remaining))}` : 'sin texto'}
        </span>
      </div>
    </div>
  );
}

export function PrompterStyleEditor({ style, onChange }: { style: PrompterStyle; onChange: (p: Partial<PrompterStyle>) => void }) {
  return (
    <div className="style-editor">
      <div className="preset-row">
        {PROMPTER_PRESETS.map((p) => (
          <button key={p.id} className="chip" onClick={() => onChange(p.style)}>
            {p.label}
          </button>
        ))}
      </div>
      <Field label="Tipo de letra">
        <select className="select" value={style.font} onChange={(e) => onChange({ font: e.target.value as PrompterStyle['font'] })}>
          {Object.entries(FONTS).map(([k, f]) => (
            <option key={k} value={k}>
              {f.label}
            </option>
          ))}
        </select>
      </Field>
      <Range label="Tamaño de letra" value={style.fontSize} min={24} max={160} onChange={(v) => onChange({ fontSize: v })} format={(v) => `${v}px`} />
      <Range label="Grosor" value={style.fontWeight} min={300} max={900} step={100} onChange={(v) => onChange({ fontWeight: v })} />
      <Range label="Interlineado" value={style.lineHeight} min={1} max={2.5} step={0.1} onChange={(v) => onChange({ lineHeight: v })} format={(v) => v.toFixed(1)} />
      <Range label="Ancho del texto" value={style.width} min={40} max={100} onChange={(v) => onChange({ width: v })} format={(v) => `${v}%`} />
      <Range label="Espacio entre párrafos" value={style.paragraphGap} min={0} max={120} onChange={(v) => onChange({ paragraphGap: v })} format={(v) => `${v}px`} />
      <Range label="Márgenes laterales" value={style.margin} min={0} max={200} onChange={(v) => onChange({ margin: v })} format={(v) => `${v}px`} />
      <Range label="Posición de lectura" value={Math.round(style.readPosition * 100)} min={15} max={70} onChange={(v) => onChange({ readPosition: v / 100 })} format={(v) => `${v}%`} />
      <Field label="Alineación">
        <Segmented
          label="Alineación"
          value={style.align}
          options={[
            { value: 'left', label: 'Izquierda' },
            { value: 'center', label: 'Centro' },
            { value: 'right', label: 'Derecha' },
          ]}
          onChange={(v) => onChange({ align: v })}
        />
      </Field>
      <div className="color-row">
        <Field label="Color del texto">
          <input type="color" className="color" value={style.textColor} onChange={(e) => onChange({ textColor: e.target.value })} />
        </Field>
        <Field label="Color del fondo">
          <input type="color" className="color" value={style.bgColor} onChange={(e) => onChange({ bgColor: e.target.value })} />
        </Field>
      </div>
    </div>
  );
}

export function ScriptStats({ content }: { content: string }) {
  return <span>{countWords(content)} palabras · {formatReading(readingSeconds(content))}</span>;
}
