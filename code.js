"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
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
figma.ui.onmessage = (msg) => __awaiter(void 0, void 0, void 0, function* () {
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
                    throw new Error(`La columna "${column.key}" necesita al menos ${rowCount} celdas visibles.`);
                }
            });
            const nodesToLoad = [];
            columns.forEach((column) => {
                const limit = Math.min(column.cells.length, MAX_ROWS);
                for (let index = 0; index < limit; index += 1) {
                    nodesToLoad.push(column.cells[index]);
                }
            });
            yield loadFonts(nodesToLoad);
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
        }
        catch (error) {
            const message = error instanceof Error ? error.message : 'Error desconocido.';
            figma.notify(message, { error: true });
            figma.ui.postMessage({ type: 'error', message });
        }
    }
});
function parseRows(raw) {
    const trimmed = raw.trim();
    if (!trimmed) {
        throw new Error('Pega un JSON válido.');
    }
    let parsed;
    try {
        parsed = JSON.parse(trimmed);
    }
    catch (_a) {
        throw new Error('El JSON no es válido.');
    }
    let rows;
    if (Array.isArray(parsed)) {
        rows = parsed;
    }
    else if (typeof parsed === 'object' &&
        parsed !== null &&
        Array.isArray(parsed.rows)) {
        rows = parsed.rows;
    }
    else {
        throw new Error('El JSON debe ser un array o tener rows[].');
    }
    const sanitized = rows
        .filter((item) => typeof item === 'object' && item !== null)
        .map((item) => item);
    if (!sanitized.length) {
        throw new Error('El JSON no contiene filas.');
    }
    const limited = sanitized.slice(0, MAX_ROWS);
    return {
        rows: limited,
        originalCount: sanitized.length,
    };
}
function getTableSelection() {
    const { selection } = figma.currentPage;
    if (selection.length !== 1) {
        throw new Error('Selecciona una sola instancia de Table / Base.');
    }
    const node = selection[0];
    if (node.type !== 'FRAME' &&
        node.type !== 'INSTANCE' &&
        node.type !== 'COMPONENT') {
        throw new Error('La selección debe ser un Frame, Instance o Component.');
    }
    if (!('children' in node)) {
        throw new Error('El nodo seleccionado no contiene capas hijas.');
    }
    return node;
}
function collectColumns(root) {
    const headers = findNamedNodes(root, HEADER_NODE_NAMES);
    const columns = [];
    const seen = new Set();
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
            .filter((column) => Boolean(column));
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
function extractHeaderLabel(node) {
    const textNode = getVisibleTextNodes(node).find((text) => text.characters.trim().length > 0);
    return textNode ? textNode.characters.trim() : null;
}
function findColumnRoot(node) {
    let current = node.parent;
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
function hasCellDescendant(node) {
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
function findColumnCells(node) {
    const cells = [];
    const visit = (current) => {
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
function findNamedNodes(node, names) {
    const matches = [];
    const visit = (current) => {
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
function findColumnContainers(node) {
    return findNamedNodes(node, COLUMN_NODE_NAMES).filter((candidate) => 'children' in candidate);
}
function buildColumnFromContainer(container) {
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
function nodeNameMatches(node, names) {
    return names.some((candidate) => candidate === node.name);
}
function getAbsoluteX(node) {
    const matrix = node.absoluteTransform;
    return matrix[0][2];
}
function isSceneNodeWithChildren(node) {
    if (!('children' in node)) {
        return false;
    }
    return node.type !== 'PAGE' && node.type !== 'DOCUMENT';
}
function isBranchVisible(node) {
    let current = node;
    while (current) {
        if ('visible' in current && current.visible === false) {
            return false;
        }
        current = current.parent;
    }
    return true;
}
function getVisibleTextNodes(scope) {
    const result = [];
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
function formatCellValue(value) {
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
function loadFonts(nodes) {
    return __awaiter(this, void 0, void 0, function* () {
        const fonts = new Map();
        nodes.forEach((node) => {
            collectFonts(node).forEach((font) => {
                fonts.set(`${font.family}__${font.style}`, font);
            });
        });
        for (const font of fonts.values()) {
            yield figma.loadFontAsync(font);
        }
    });
}
function collectFonts(node) {
    if (node.fontName !== figma.mixed) {
        return [node.fontName];
    }
    const fetched = new Map();
    const length = node.characters.length;
    if (length === 0) {
        return [];
    }
    for (let index = 0; index < length; index += 1) {
        const font = node.getRangeFontName(index, index + 1);
        if (font !== figma.mixed) {
            fetched.set(`${font.family}__${font.style}`, font);
        }
    }
    return Array.from(fetched.values());
}
