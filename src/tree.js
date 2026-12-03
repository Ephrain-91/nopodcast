/*
 * NoPodcast DOM tree helpers.
 *
 * UMD and DOM-free: it only reads `nodeType` and `parentNode`, so the root
 * selection can be tested in Node with plain objects.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.NoPodcastTree = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Keep only the nodes that are not contained by another element of the same
  // batch. Processing a container already covers its descendants, so this
  // avoids redundant work.
  //
  // The previous implementation compared every node against every other node
  // with `contains()` (O(n^2)), which blocked the main thread for seconds when
  // a continuation added thousands of nodes. Walking the ancestors with a Set
  // is O(n * depth) and keeps the same semantics: only element nodes count as
  // containers, and text nodes are kept unless an element ancestor is pending.
  function pickRoots(nodes) {
    if (!nodes || nodes.length === 0) return [];

    var elements = new Set();
    for (var i = 0; i < nodes.length; i += 1) {
      var node = nodes[i];
      if (node && node.nodeType === 1) elements.add(node);
    }

    var roots = [];
    for (var j = 0; j < nodes.length; j += 1) {
      var current = nodes[j];
      if (!current) continue;

      var ancestor = current.parentNode;
      var covered = false;

      while (ancestor) {
        if (elements.has(ancestor)) {
          covered = true;
          break;
        }
        ancestor = ancestor.parentNode;
      }

      if (!covered) roots.push(current);
    }

    return roots;
  }

  return {
    pickRoots: pickRoots,
  };
});
