/**
 * Shared KaTeX macros for `$...$`, `$$...$$` and the <Math> component (issue #374).
 * Documented on the "Writing pages" guide.
 */
export const katexMacros = {
  '\\R': '\\mathbb{R}',
  '\\N': '\\mathbb{N}',
  '\\Z': '\\mathbb{Z}',
  '\\Q': '\\mathbb{Q}',
  '\\C': '\\mathbb{C}',
  '\\F': '\\mathbb{F}',
  '\\norm': '\\left\\lVert #1 \\right\\rVert',
  '\\abs': '\\left\\lvert #1 \\right\\rvert',
  '\\floor': '\\left\\lfloor #1 \\right\\rfloor',
  '\\ceil': '\\left\\lceil #1 \\right\\rceil',
  '\\set': '\\left\\{ #1 \\right\\}',
  '\\dd': '\\mathop{}\\!\\mathrm{d}',
  '\\deriv': '\\frac{\\mathrm{d} #1}{\\mathrm{d} #2}',
  '\\pderiv': '\\frac{\\partial #1}{\\partial #2}',
  '\\bigO': '\\mathcal{O}\\left(#1\\right)',
  '\\argmin': '\\operatorname*{arg\\,min}',
  '\\argmax': '\\operatorname*{arg\\,max}',
};

/** Options shared by rehype-katex and the <Math> component. */
export const katexOptions = {
  macros: katexMacros,
  output: 'htmlAndMathml',
  strict: 'ignore',
  trust: false,
};
