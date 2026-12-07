// swift-tools-version: 6.0
import PackageDescription

// Moteur partagé iPhone / Apple Watch : parsing GPX, trace, guidage, enregistrement.
// Pur Foundation : testable sur Mac avec `swift test`.
let package = Package(
    name: "TrailNavKit",
    defaultLocalization: "fr",
    platforms: [.iOS(.v18), .watchOS(.v11), .macOS(.v15)],
    products: [.library(name: "TrailNavKit", targets: ["TrailNavKit"])],
    targets: [
        .target(name: "TrailNavKit"),
        .testTarget(name: "TrailNavKitTests", dependencies: ["TrailNavKit"], resources: [.copy("Fixtures")]),
    ],
    swiftLanguageModes: [.v6]
)
