// src/config.js

export const CAMERA_CONFIG = {
  // Treat these as "pan offsets" (translate values) in your current system:
  // transform = translate(pan.x, pan.y) scale(zoom)
  pointA: { x: 400, y: 400 },
  pointB: { x: 300, y: 400 },

  // Zoom settings
  viewer: {
    startZoom: 0.82,
    endZoom: 1.12,
    introMs: 1800
  },

  editor: {
    zoom: 1.0
  },

  // Zoom clamp
  zoomLimits: {
    min: 0.04,
    max: 2.5
  }
};

export const TREE_LAYOUT_CONFIG = {
  // Tile geometry.
  nodeSize: 90,

  // Vertical gap between tiles inside one visible column.
  gapY: 100,

  // Horizontal gap between parent and child columns.
  // Actual column step is nodeSize + gapX.
  gapX: 180,

  // Height of the editor-only "+" button below a column.
  plusHeight: 44,

  // Vertical gap between expanded child subtrees owned by different child tiles.
  siblingGap: 180,

  // Vertical gap between multiple child-set columns spawned from the same child tile.
  sameParentSetGap: 40,

  // Vertical gap between separate root explorations.
  rootGap: 300
};

export const CANVAS_INTRO_CONFIG = {
  header: {
    text: "the Nature of Code",
    x: -220,
    y: -100
  },
  subheader: {
    text: "Aditya De\nITP | NYU\nSpring 2026",
    x: -225,
    y: 135
  },
  body: {
    text: `An interactive archive of my Nature of Code experiments. Each branch documents how a sketch changed through testing, mistakes, and visual exploration.`,
    links: [],
    x: -225,
    y: 256,
    width: 700
  },
  treeStartY: 200,
  about: {
    title: "About this project",
    text: `This website began as a simple attempt to document my assignments for the Nature of Code class at NYU ITP. It evolved into a code-blogging tool where writing, experimentation, iteration, and outcomes live together.\n\nTeaching p5.js while AI rapidly changed education made me question what we teach and assess when we teach code. For me, the answer lies in process: the experiments, mistakes, refinements, and logic that lead to an outcome.\n\nThe structure was inspired by my collaboration with Adam Kallish, mentor and friend, whose design-thinking pedagogy makes documentation and outcome feel like one continuous process. The repository contains a blank version of this tool for anyone who wants to try it.`,
    links: [
      { text: "Adam Kallish", href: "https://www.linkedin.com/in/kallish01/" },
      { text: "repository", href: "https://github.com/adityade8k/BranchNotebook" }
    ]
  }
};

export const TILE_INDEX_CONFIG = {
  show: true,
  offsetX: 7,
  color: "rgba(255, 255, 255, 0.58)",
  fontSize: 11,
  fontWeight: 800
};

export const WIRE_CONFIG = {
  svgSize: 50000,
  stroke: "rgba(255,255,255,0.25)",
  strokeWidth: 2,
  sameColumnStroke: "rgba(255,255,255,0.18)",
  sameColumnStrokeWidth: 1.6,
  starStroke: "rgba(255,255,255,0.35)",
  starStrokeWidth: 2.25,
  starDash: "6 6",
  arrowFill: "rgb(255,255,255)",
  arrowMarkerWidth: 6,
  arrowMarkerHeight: 6
};

export const TEXT_BOX_CONFIG = {
  defaultText: "Text box",
  width: 220,
  height: 96,
  minWidth: 80,
  minHeight: 44,
  fontSize: 14,
  minFontSize: 8,
  maxFontSize: 160,
  saveDebounceMs: 180
};

export const CANVAS_IMAGE_CONFIG = {
  width: 240,
  height: 180,
  minWidth: 40,
  minHeight: 40,
  saveDebounceMs: 180
};

export const PAN_ZOOM_CONFIG = {
  minZoom: 0.25,
  maxZoom: 2.5,
  animationMs: 900
};
