const PLUGIN_VERSION = 'v1.5 Power By fabian.morarobles@publicissapient.com';
const MAX_ROWS = 12;

const HEADER_NODE_NAMES = ['Header', 'TableHead', '<TableHead>'];
const COLUMN_NODE_NAMES = ['Col-Container', 'Column', 'TableColumn'];
const CELL_NODE_NAMES = [
  'TableCell',
  '<TableCell>',
  'Cell',
  'Table_Cell',
  'TableRowCell',
];

figma.showUI(__html__, { width: 360, height: 360 });

type PluginMessage =
  | { type: 'apply'; payload: string }
  | { type: 'cancel' }
  | { type: 'ready' };

type JsonRow = Record<string, unknown>;

type ColumnDefinition = {
  key: string;
  cells: TextNode[];
  position: number;
  sourceId: string;
};

figma.ui.onmessage = async (msg: PluginMessage) => {
  if (msg.type === 'cancel') {
    figma.closePlugin();
    return;
  }

  if (msg.type === 'ready') {
    figma.ui.postMessage({ type: 'version', value: PLUGIN_VERSION });
    return;
  }

  if (msg.type === 'apply') {
    try {
      const { rows, originalCount } = parseRows(msg.payload);
      const selection = getTableSelection();
      const columns = collectColumns(selection);

      if (!columns.length) {
        throw new Error('No se encontraron columnas activas con headers visibles.');
      }

      const rowCount = Math.min(rows.length, MAX_ROWS);

      if (rowCount === 0) {
        throw new Error('El JSON no contiene filas.');
      }

      columns.forEach((column) => {
        if (column.cells.length < rowCount) {
          throw new Error(
            `La columna "${column.key}" necesita al menos ${rowCount} celdas visibles.`
          );
        }
      });

      const nodesToLoad: TextNode[] = [];
      columns.forEach((column) => {
        const limit = Math.min(column.cells.length, MAX_ROWS);
        for (let index = 0; index < limit; index += 1) {
          nodesToLoad.push(column.cells[index]);
        }
      });

      await loadFonts(nodesToLoad);

      for (let rowIndex = 0; rowIndex < rowCount; rowIndex += 1) {
        const rowData = rows[rowIndex];
        columns.forEach((column) => {
          const cell = column.cells[rowIndex];
          cell.characters = formatCellValue(rowData[column.key]);
        });
      }

      columns.forEach((column) => {
        const limit = Math.min(column.cells.length, MAX_ROWS);
        for (let index = rowCount; index < limit; index += 1) {
          column.cells[index].characters = '';
        }
      });

      const truncatedNotice = originalCount > rowCount;
      const insertedMessage = truncatedNotice
        ? `Se insertaron ${rowCount} filas (de ${originalCount}).`
        : `Se insertaron ${rowCount} fila${rowCount === 1 ? '' : 's'}.`;

      figma.notify(insertedMessage);
      figma.ui.postMessage({ type: 'applied', count: rowCount });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Error desconocido.';
      figma.notify(message, { error: true });
      figma.ui.postMessage({ type: 'error', message });
    }
  }
};

function parseRows(raw: string): { rows: JsonRow[]; originalCount: number } {
  const trimmed = raw.trim();

  if (!trimmed) {
    throw new Error('Pega un JSON válido.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new Error('El JSON no es válido.');
  }

  let rows: unknown;
  if (Array.isArray(parsed)) {
    rows = parsed;
  } else if (
    typeof parsed === 'object' &&
    parsed !== null &&
    Array.isArray((parsed as { rows?: unknown }).rows)
  ) {
    rows = (parsed as { rows: unknown }).rows;
  } else {
    throw new Error('El JSON debe ser un array o tener rows[].');
  }

  const sanitized = (rows as unknown[])
    .filter((item) => typeof item === 'object' && item !== null)
    .map((item) => item as JsonRow);

  if (!sanitized.length) {
    throw new Error('El JSON no contiene filas.');
  }

  const limited = sanitized.slice(0, MAX_ROWS);

  return {
    rows: limited,
    originalCount: sanitized.length,
  };
}

function getTableSelection():
  | (FrameNode & ChildrenMixin)
  | (InstanceNode & ChildrenMixin)
  | (ComponentNode & ChildrenMixin) {
  const { selection } = figma.currentPage;

  if (selection.length !== 1) {
    throw new Error('Selecciona una sola instancia de Table / Base.');
  }

  const node = selection[0];

  if (
    node.type !== 'FRAME' &&
    node.type !== 'INSTANCE' &&
    node.type !== 'COMPONENT'
  ) {
    throw new Error('La selección debe ser un Frame, Instance o Component.');
  }

  if (!('children' in node)) {
    throw new Error('El nodo seleccionado no contiene capas hijas.');
  }

  return node;
}

function collectColumns(
  root: (SceneNode & ChildrenMixin) | SceneNode
): ColumnDefinition[] {
  const headers = findNamedNodes(root, HEADER_NODE_NAMES);
  const columns: ColumnDefinition[] = [];
  const seen = new Set<string>();

  headers.forEach((header) => {
    const key = extractHeaderLabel(header);
    if (!key) {
      return;
    }

    const columnRoot = findColumnRoot(header);
    if (!columnRoot || seen.has(columnRoot.id)) {
      return;
    }

    if (!isBranchVisible(columnRoot)) {
      return;
    }

    const cells = findColumnCells(columnRoot);
    if (!cells.length) {
      return;
    }

    columns.push({
      key,
      cells,
      position: getAbsoluteX(columnRoot),
      sourceId: columnRoot.id,
    });
    seen.add(columnRoot.id);
  });

  if (!columns.length) {
    const fallbackColumns = findColumnContainers(root)
      .map((container) => buildColumnFromContainer(container))
      .filter((column): column is ColumnDefinition => Boolean(column));

    fallbackColumns.forEach((column) => {
      if (!seen.has(column.sourceId)) {
        columns.push(column);
        seen.add(column.sourceId);
      }
    });
  }

  columns.sort((a, b) => a.position - b.position);
  return columns;
}

function extractHeaderLabel(node: SceneNode): string | null {
  const textNode = getVisibleTextNodes(node).find(
    (text) => text.characters.trim().length > 0
  );
  return textNode ? textNode.characters.trim() : null;
}

function findColumnRoot(node: SceneNode): (SceneNode & ChildrenMixin) | null {
  let current: BaseNode | null = node.parent;

  while (current) {
    if (isSceneNodeWithChildren(current)) {
      if (hasCellDescendant(current)) {
        return current;
      }
    }
    current = current.parent;
  }

  return null;
}

function hasCellDescendant(node: SceneNode & ChildrenMixin): boolean {
  return node.children.some((child) => {
    if (nodeNameMatches(child, CELL_NODE_NAMES)) {
      return true;
    }
    if ('children' in child) {
      return hasCellDescendant(child);
    }
    return false;
  });
}

function findColumnCells(node: SceneNode & ChildrenMixin): TextNode[] {
  const cells: TextNode[] = [];

  const visit = (current: SceneNode) => {
    if (nodeNameMatches(current, CELL_NODE_NAMES)) {
      const textNode = getVisibleTextNodes(current).find(() => true);
      if (textNode) {
        cells.push(textNode);
      }
      return;
    }

    if ('children' in current) {
      current.children.forEach((child) => visit(child));
    }
  };

  node.children.forEach((child) => visit(child));

  return cells;
}

function findNamedNodes(
  node: SceneNode,
  names: string[]
): SceneNode[] {
  const matches: SceneNode[] = [];

  const visit = (current: SceneNode) => {
    if (nodeNameMatches(current, names)) {
      matches.push(current);
    }
    if ('children' in current) {
      current.children.forEach((child) => visit(child));
    }
  };

  visit(node);
  return matches;
}

function findColumnContainers(
  node: SceneNode
): (SceneNode & ChildrenMixin)[] {
  return findNamedNodes(node, COLUMN_NODE_NAMES).filter(
    (candidate): candidate is SceneNode & ChildrenMixin =>
      'children' in candidate
  );
}

function buildColumnFromContainer(
  container: SceneNode & ChildrenMixin
): ColumnDefinition | null {
  const headerNode = findNamedNodes(container, HEADER_NODE_NAMES)[0];
  const key = headerNode ? extractHeaderLabel(headerNode) : null;

  if (!key) {
    return null;
  }

  const cells = findColumnCells(container);

  if (!cells.length) {
    return null;
  }

  return {
    key,
    cells,
    position: getAbsoluteX(container),
    sourceId: container.id,
  };
}

function nodeNameMatches(node: SceneNode, names: string[]): boolean {
  return names.some((candidate) => candidate === node.name);
}

function getAbsoluteX(node: SceneNode): number {
  const matrix = node.absoluteTransform;
  return matrix[0][2];
}

function isSceneNodeWithChildren(
  node: BaseNode | SceneNode
): node is SceneNode & ChildrenMixin {
  if (!('children' in node)) {
    return false;
  }
  return node.type !== 'PAGE' && node.type !== 'DOCUMENT';
}

function isBranchVisible(node: SceneNode): boolean {
  let current: BaseNode | null = node;
  while (current) {
    if ('visible' in current && current.visible === false) {
      return false;
    }
    current = current.parent;
  }
  return true;
}

function getVisibleTextNodes(scope: SceneNode): TextNode[] {
  const result: TextNode[] = [];

  if ('visible' in scope && !scope.visible) {
    return result;
  }

  if (scope.type === 'TEXT') {
    result.push(scope);
    return result;
  }

  if ('children' in scope) {
    scope.children.forEach((child) => {
      result.push(...getVisibleTextNodes(child));
    });
  }

  return result;
}

function formatCellValue(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  return '';
}

async function loadFonts(nodes: TextNode[]): Promise<void> {
  const fonts = new Map<string, FontName>();

  nodes.forEach((node) => {
    collectFonts(node).forEach((font) => {
      fonts.set(`${font.family}__${font.style}`, font);
    });
  });

  for (const font of fonts.values()) {
    await figma.loadFontAsync(font);
  }
}

function collectFonts(node: TextNode): FontName[] {
  if (node.fontName !== figma.mixed) {
    return [node.fontName as FontName];
  }

  const fetched = new Map<string, FontName>();
  const length = node.characters.length;

  if (length === 0) {
    return [];
  }

  for (let index = 0; index < length; index += 1) {
    const font = node.getRangeFontName(index, index + 1);
    if (font !== figma.mixed) {
      fetched.set(`${font.family}__${font.style}`, font as FontName);
    }
  }

  return Array.from(fetched.values());
}
