import Foundation
import Security
import Darwin

// One item per service. No credentials in command arguments or terminal output.
func stop(_ message: String) -> Never {
    FileHandle.standardError.write(Data((message + "\n").utf8))
    exit(1)
}
func prompt(_ name: String) -> String {
    var bytes = [CChar](repeating: 0, count: 4096)
    guard readpassphrase(name + " (입력 숨김) > ", &bytes, 4096, RPP_REQUIRE_TTY) != nil,
          let value = String(validatingCString: bytes), !value.isEmpty, value.utf8.count < 4095,
          !value.contains(where: { $0.isWhitespace }) else { stop("입력을 확인해 주세요.") }
    return value
}
func item(_ name: String) -> [String: Any] {
    [kSecClass as String: kSecClassGenericPassword,
     kSecAttrAccount as String: "local",
     kSecAttrService as String: "TradingAgents.DevG15.Toss.ReadOnly." + name]
}
func save(_ name: String, _ data: Data) {
    let attributes = [kSecValueData as String: data]
    let query = item(name)
    var status = SecItemUpdate(query as CFDictionary, attributes as CFDictionary)
    if status == errSecItemNotFound {
        status = SecItemAdd(query.merging(attributes) { _, new in new } as CFDictionary, nil)
    }
    guard status == errSecSuccess else { stop("키체인 저장 실패 (\(status))") }
}
let args = Array(CommandLine.arguments.dropFirst())
switch args {
case ["setup"]:
    let id = prompt("Client ID")
    let secret = prompt("Client Secret")
    guard let data = try? JSONEncoder().encode(["client_id": id, "client_secret": secret]) else { stop("입력 오류") }
    let status = SecItemDelete(item("token") as CFDictionary)
    guard status == errSecSuccess || status == errSecItemNotFound else { stop("기존 토큰 정리 실패") }
    save("credentials", data)
    print("Mac 키체인에 저장했습니다. 연결 확인은 npm run toss -- connect 를 실행하세요.")
case ["save-token"]:
    let data = FileHandle.standardInput.readDataToEndOfFile()
    guard !data.isEmpty else { stop("토큰 없음") }
    save("token", data)
case ["credentials"], ["token"]:
    // Only return secrets on the private pipe created by the parent process.
    guard fcntl(3, F_GETFD) != -1, isatty(3) == 0 else { stop("전용 연결이 필요합니다.") }
    var query = item(args[0])
    query[kSecReturnData as String] = true
    var value: CFTypeRef?
    let status = SecItemCopyMatching(query as CFDictionary, &value)
    if status == errSecItemNotFound { exit(0) }
    guard status == errSecSuccess, let data = value as? Data else { stop("키체인 접근 실패 (\(status))") }
    FileHandle(fileDescriptor: 3).write(data)
default: stop("지원하지 않는 작업입니다.")
}
