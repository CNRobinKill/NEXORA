# Document PDF fonts

`NotoSansSC-Regular.ttf` and `NotoSansSC-Bold.ttf` in this directory are
binary fonts used by the API's server-side PDF generator
(`src/purchase/document-pdf.service.ts`). They are subsets of
Noto Sans CJK SC (SIL Open Font License 1.1), subsetted to the GBK
character set plus Latin/punctuation/fullwidth forms (~22.5k glyphs,
~5 MB each) so business documents render Chinese correctly.

The GitHub snapshot sync only carries UTF-8 text files, so these two
`.ttf` files are **not** in the GitHub repository — they are deployed to
the test server together with the source tree. To recreate them, take
Noto Sans CJK SC (Regular/Bold, the `sc` face of the TTC) and subset to
the GBK charset with fontTools, or drop in the full fonts under the same
file names. If the fonts are missing at runtime, the PDF service logs a
warning and falls back to Helvetica (Chinese text will not render).
