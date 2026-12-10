/*
Copyright 2026 Rick van Hattem

SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE in the repository root for full details.
*/

/** Elements that start a new line, which a cell of a markdown table cannot hold. */
const LINE_BREAKING_ELEMENTS =
    "br, hr, p, div, pre, blockquote, h1, h2, h3, h4, h5, h6, ul, ol, li, details, summary, " +
    "table, caption, thead, tbody, tfoot, tr, th, td";

/** Put the content of a cell on one line and escape what would end the cell. Inline formatting is kept. */
function flattenCell(cell: HTMLTableCellElement): Node[] {
    for (const element of cell.querySelectorAll(LINE_BREAKING_ELEMENTS)) {
        element.replaceWith(" ", ...element.childNodes, " ");
    }
    for (const link of cell.querySelectorAll("a[href]")) {
        link.setAttribute("href", link.getAttribute("href")!.replaceAll("|", "%7C"));
    }
    cell.normalize();

    const texts = cell.ownerDocument.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) {
        const text = texts.currentNode as Text;
        text.data = text.data.replace(/\s+/g, " ").replaceAll("|", "\\|");
    }

    const { firstChild, lastChild } = cell;
    if (firstChild instanceof Text) firstChild.data = firstChild.data.trimStart();
    if (lastChild instanceof Text) lastChild.data = lastChild.data.trimEnd();
    return [...cell.childNodes];
}

/**
 * Replace an HTML table with the text of a markdown table. The cells keep their inline elements.
 * Markdown tables need a header, so the first row becomes the header when the table has none.
 * @param table the table to replace, which must be in a document
 */
export function replaceTableWithMarkdown(table: HTMLTableElement): void {
    const document = table.ownerDocument;
    const replacements: HTMLElement[] = [];

    if (table.caption) {
        const caption = document.createElement("div");
        caption.append(...table.caption.childNodes);
        replacements.push(caption);
    }

    const rows = [...table.rows].filter((row) => row.cells.length > 0);
    if (rows.length > 0) {
        const columnCount = Math.max(...rows.map((row) => row.cells.length));
        const markdown = document.createElement("div");
        rows.forEach((row, rowIndex) => {
            if (rowIndex > 0) markdown.append(document.createElement("br"));
            markdown.append("|");
            for (const cell of row.cells) {
                markdown.append(" ", ...flattenCell(cell), " |");
            }
            if (rowIndex === 0) {
                // Only the header needs every column. Filling up all rows would let a small message
                // with many rows and one long row become a huge text.
                markdown.append("  |".repeat(columnCount - row.cells.length));
                markdown.append(document.createElement("br"), `|${" --- |".repeat(columnCount)}`);
            }
        });
        replacements.push(markdown);
    }

    table.replaceWith(...replacements);
}
