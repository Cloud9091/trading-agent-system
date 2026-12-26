import Foundation
import PDFKit
let input = FileHandle.standardInput.readDataToEndOfFile()
guard let pdf = PDFDocument(data: input), !pdf.isLocked else {exit(1)}
var pages = [String]()
for i in 0..<min(pdf.pageCount,100) {
  pages.append(String((pdf.page(at:i)?.string ?? "").prefix(15000)))
}
FileHandle.standardOutput.write(try JSONEncoder().encode(pages))
