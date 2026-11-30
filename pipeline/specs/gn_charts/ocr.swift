// Usage: ocr <image>  -> JSON lines, one per whitespace-separated word:
// {text, line, conf, x, y, w, h} in pixel coords (top-left origin). `line` groups words Vision read as one line.
import Foundation
import Vision
import AppKit

let path = CommandLine.arguments[1]
guard let img = NSImage(contentsOfFile: path),
      let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
  FileHandle.standardError.write("cannot read \(path)\n".data(using: .utf8)!); exit(1)
}
let W = Double(cg.width), H = Double(cg.height)
let req = VNRecognizeTextRequest()
req.recognitionLevel = .accurate
req.usesLanguageCorrection = false
try VNImageRequestHandler(cgImage: cg, options: [:]).perform([req])
for (li, obs) in (req.results ?? []).enumerated() {
  guard let top = obs.topCandidates(1).first else { continue }
  let s = top.string
  var idx = s.startIndex
  while idx < s.endIndex {
    while idx < s.endIndex && s[idx] == " " { idx = s.index(after: idx) }
    if idx == s.endIndex { break }
    var end = idx
    while end < s.endIndex && s[end] != " " { end = s.index(after: end) }
    let range = idx..<end
    let b = (try? top.boundingBox(for: range))??.boundingBox ?? obs.boundingBox
    let o: [String: Any] = [
      "text": String(s[range]), "line": li, "conf": Double(top.confidence),
      "x": b.minX * W, "y": (1 - b.maxY) * H, "w": b.width * W, "h": b.height * H,
    ]
    print(String(data: try JSONSerialization.data(withJSONObject: o), encoding: .utf8)!)
    idx = end
  }
}
