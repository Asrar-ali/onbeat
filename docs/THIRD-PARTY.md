# Third-party data

## Word suggestions seed list (src/lib/predict/seed-words.ts)

About 330 everyday words written for OnBeat, then the most frequent plain lower-case words from the npm package
`popular-english-words` 1.0.2 (https://github.com/tkoop/popular-english-words), which lists words by how often they
appear in Wikipedia. Licence: ISC, which allows commercial use. Only word order (counts) is used; no text, code or
other assets are copied. Lazy-loaded when typing starts.
