# Third-party notices

C' Lifts by KB is licensed under the GNU Affero General Public License v3.0 only (`LICENSE`).

Inspired by GymMane by InlitX. This is a credit, not a derivation: no code, schemas, texts or images from GymMane (GPL-3.0) are used.

## react-native-body-highlighter 3.2.0

Source: https://github.com/HichamELBSI/react-native-body-highlighter

C' Lifts by KB uses the package's body illustration paths (male and female, front and back), unmodified, for the muscle map on the Body tab and the muscle tiles. None of the package's code is used. The paths are copied into `src/data/bodyart/` by `scripts/make-bodyart.mjs`.

```
MIT License

Copyright (c) 2022 ELABBASSI Hicham

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Animated coach form demos

The animated coach form demo clips and stills shown in C' Lifts by KB are original project media. They are excluded from the public git repository and are not covered by the app's AGPL licence. They are encoded into a build from a local media folder when present; a build without that folder succeeds with no demo clips.

## YouTube coaching research

Public videos informed some original coaching paraphrases. Those videos, captions, thumbnails and channel identities remain their respective owners' material and are not redistributed under the app's AGPL licence. C' Lifts does not embed YouTube media or make automatic YouTube requests.

## @mlc-ai/web-llm and opt-in open-weight models

Optional on-device browser inference uses `@mlc-ai/web-llm` (Apache License 2.0, Copyright MLC AI) to run user-selected open-weight models (`SmolLM2-360M-Instruct`, `Qwen3-0.6B`, `Qwen3-1.7B`, each licensed under Apache License 2.0) strictly locally on the user's device. Model weights are never bundled in C' Lifts; they are fetched from Hugging Face and GitHub only if the user explicitly opts in to download a local model.
