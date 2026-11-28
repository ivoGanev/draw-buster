export interface User {
  id: string;
  email: string;
  createdAt: string;
}

export interface Board {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export type ElementType =
  | 'rectangle'
  | 'ellipse'
  | 'diamond'
  | 'arrow'
  | 'line'
  | 'freehand'
  | 'text'
  | 'bubble'
  | 'icon';

export type FillStyle = 'none' | 'solid' | 'halftone' | 'hatch';
export type FontKind = 'bangers' | 'comic';

export interface ElementStyle {
  stroke: string;
  fill: string;
  fillStyle: FillStyle;
  strokeWidth: number;
  roughness: number;
  shadow: boolean;
  font: FontKind;
  fontSize: number;
  text?: string;
  icon?: string;
}

export type Point = [number, number];

export interface Binding {
  elementId: string;
}

export interface Bindings {
  start?: Binding;
  end?: Binding;
}

export interface DrawElement {
  id: string;
  type: ElementType;
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
  zIndex: number;
  /** Relative to (x, y). Used by line, arrow and freehand; bubble keeps its tail tip here. */
  points: Point[];
  style: ElementStyle;
  /** Arrow ends attached to other elements; the end follows the element when it moves. */
  bindings?: Bindings;
  seed: number;
  version: number;
}

export interface BoardWithElements extends Board {
  elements: DrawElement[];
}
