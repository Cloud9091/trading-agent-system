import Foundation
import Vision

// Paths are content hashes in the private image directory.
for name in CommandLine.arguments.dropFirst() {
    guard name.count == 64, name.allSatisfy({ $0.isHexDigit }) else { continue }
    autoreleasepool {
        let request = VNRecognizeTextRequest()
        request.recognitionLanguages = ["ko-KR", "en-US"]
        request.preferBackgroundProcessing = true
        request.recognitionLevel = .accurate
        do {
            try VNImageRequestHandler(url: URL(fileURLWithPath: name)).perform([request])
            let lines = (request.results ?? []).compactMap { $0.topCandidates(1).first?.string }
            let output = [name, lines.joined(separator:" ")]
            if let data = try? JSONEncoder().encode(output) { print(String(decoding:data,as:UTF8.self)) }
        } catch { print("[\"\(name)\",\"\"]") }
    }
}
