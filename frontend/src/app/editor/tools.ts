import { Tool } from './editor.store';

export interface ToolDef {
  id: Tool;
  label: string;
  key: string;
  icon: string;
}

export const TOOLS: ToolDef[] = [
  { id: 'hand', label: 'Hand (pan)', key: 'H', icon: 'M8 12V5.5a1.5 1.5 0 013 0V11m0-6.5a1.5 1.5 0 013 0V11m0-5a1.5 1.5 0 013 0v5.5m0-2a1.5 1.5 0 013 0V15a7 7 0 01-7 7h-1.5a6 6 0 01-5-2.7l-3.2-5a1.6 1.6 0 012.6-1.8L8 15' },
  { id: 'select', label: 'Select', key: 'V', icon: 'M5 3l13 8-6 1.5-2.5 6.5z' },
  { id: 'rectangle', label: 'Rectangle', key: 'R', icon: 'M4 6h16v12H4z' },
  { id: 'diamond', label: 'Diamond', key: 'D', icon: 'M12 3l9 9-9 9-9-9z' },
  { id: 'ellipse', label: 'Ellipse', key: 'O', icon: 'M3 12a9 7 0 1018 0a9 7 0 10-18 0' },
  { id: 'arrow', label: 'Arrow', key: 'A', icon: 'M4 20L20 4M20 4h-8M20 4v8' },
  { id: 'line', label: 'Line', key: 'L', icon: 'M4 20L20 4' },
  { id: 'freehand', label: 'Pencil', key: 'P', icon: 'M3 17c3-6 5-10 8-6s4 6 7 0c1-2 2-4 3-5' },
  { id: 'text', label: 'Text', key: 'T', icon: 'M5 5h14M12 5v14M9 19h6' },
  { id: 'bubble', label: 'Speech bubble', key: 'B', icon: 'M4 4h16v11H11l-5 4.5V15H4z' },
];

export const TOOL_BY_KEY = new Map<string, Tool>(TOOLS.map((t) => [t.key.toLowerCase(), t.id]));
