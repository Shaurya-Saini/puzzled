// Pure geometry helpers shared by the board. All piece positions are stored
// as normalized fractions (0..1) of the play field so they stay consistent
// across screens of different pixel sizes (the field has a fixed aspect ratio).

export const FIELD_ASPECT = 1.6; // width / height of the play field

// Fraction of the field the assembled picture is allowed to occupy.
const BOARD_MAX_W = 0.72;
const BOARD_MAX_H = 0.9;

/**
 * Work out where the assembled picture sits inside the field, in pixels.
 */
export function computeLayout(fieldW, fieldH, imageAspect, rows, cols) {
  const maxW = fieldW * BOARD_MAX_W;
  const maxH = fieldH * BOARD_MAX_H;

  let boardW;
  let boardH;
  if (maxW / maxH > imageAspect) {
    boardH = maxH;
    boardW = boardH * imageAspect;
  } else {
    boardW = maxW;
    boardH = boardW / imageAspect;
  }

  const boardLeft = (fieldW - boardW) / 2;
  const boardTop = (fieldH - boardH) / 2;
  const pieceW = boardW / cols;
  const pieceH = boardH / rows;

  return { boardW, boardH, boardLeft, boardTop, pieceW, pieceH };
}

/** Normalized (0..1) top-left where a piece belongs when solved. */
export function targetFor(piece, layout, fieldW, fieldH) {
  const leftPx = layout.boardLeft + piece.col * layout.pieceW;
  const topPx = layout.boardTop + piece.row * layout.pieceH;
  return { x: leftPx / fieldW, y: topPx / fieldH };
}

/** How close (in px) a dropped piece must be to snap into place. */
export function snapThreshold(layout) {
  return Math.min(layout.pieceW, layout.pieceH) * 0.4;
}
