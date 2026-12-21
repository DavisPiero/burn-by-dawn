// The isometric board (ART-ISO.md, ROADMAP.md phases I1 to I7).
//
// Phase I1 only closes the seams: this module is a stand-in that keeps the
// board contract by handing every call to the paper board, so `?skin=iso`
// already switches boards, and switching mid-game is proved, with nothing new
// on screen. Phase I2 replaces it, call by call, with the Three.js board.
//
// The contract (ART-ISO.md, The board contract) is every export below. A test
// (tests/board-contract.test.js) checks this board and the paper board both
// export the whole list, so neither can drift from it.

export {
  createBoard,
  renderPieces,
  paintPlaces,
  paintClearHexes,
  resetBoardMemory,
  dropTimeline,
  diversionTimeline,
  canisterPopAt,
  pickDiversionLine,
  hexToScreen,
  hexAtEvent,
  boardAspect,
} from '../render/board.js';
