import { describe, expect, it } from 'vitest';
import { countWords, formatDuration, readingSeconds, slugify, titleFromFilename } from './text';

describe('texto', () => {
  it('cuenta palabras ignorando espacios sobrantes', () => {
    expect(countWords('  hola   mundo\nnuevo ')).toBe(3);
    expect(countWords('   ')).toBe(0);
  });

  it('estima el tiempo de lectura a 130 ppm', () => {
    expect(readingSeconds('')).toBe(0);
    expect(readingSeconds(Array(130).fill('palabra').join(' '))).toBe(60);
  });

  it('formatea duraciones', () => {
    expect(formatDuration(5_000)).toBe('0:05');
    expect(formatDuration(65_000)).toBe('1:05');
    expect(formatDuration(3_723_000)).toBe('1:02:03');
  });

  it('genera slugs y títulos seguros', () => {
    expect(slugify('Presentación de Año Nuevo!')).toBe('presentacion-de-ano-nuevo');
    expect(slugify('***')).toBe('grabacion');
    expect(titleFromFilename('guion.final.txt')).toBe('guion.final');
  });
});
