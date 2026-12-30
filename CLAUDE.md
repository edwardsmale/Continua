# Continua

## JavaScript

### The spread operator

Don't use the spread operator (`...`) except in very lightweight situations.  It's slow for long lists, and spreading one
into a call's arguments throws an error if it's too long.

- Never use it in `Math.min` or `Math.max`, however short the list.  Use `Ren.ArrayUtils.minValue` and `maxValue` on the
  page (they return 0 for an empty list), or `minOf` and `maxOf` from `Continua.AnalysisNumbers` in `continua-analysis`,
  which runs on a worker without Ren.
- Never use it to pass a list that could be long to `push`, `unshift` or any other function.  Use a loop or `concat`.
- To copy or join lists, use `slice`, `concat` or `Array.from`.
- Don't use it in code that runs many times, such as inside the analysis's or shuffling's loops.

It's fine for copying a small object with a few changes (`{ ...track, folderId }`), for short, fixed lists such as menu
items or an element's few children, and for rest parameters, all outside busy loops.
