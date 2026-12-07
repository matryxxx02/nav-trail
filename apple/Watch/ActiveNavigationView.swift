import SwiftUI
import TrailNavKit

/// Écran de navigation : pages verticales (couronne ou glissement).
/// 1. instruction  2. trace orientée  3. stats  4. commandes
struct ActiveNavigationView: View {
    @Environment(NavigationSession.self) private var session
    @State private var page = 0

    var body: some View {
        TabView(selection: $page) {
            GuidancePage().tag(0)
            TracePage().tag(1)
            StatsPage().tag(2)
            ControlsPage().tag(3)
        }
        .tabViewStyle(.verticalPage)
        .toolbar(.hidden, for: .navigationBar)
        // une alerte importante ramène sur l'instruction
        .onChange(of: session.guide?.offRoute) { _, off in if off == true { page = 0 } }
        .onChange(of: session.guide?.wrongWay) { _, w in if w == true { page = 0 } }
    }
}

// MARK: - Instruction

struct GuidancePage: View {
    @Environment(NavigationSession.self) private var session

    var body: some View {
        let g = session.guide
        VStack(spacing: 4) {
            if session.status == .paused {
                Text("EN PAUSE").font(.caption2.weight(.bold)).foregroundStyle(.yellow)
            } else if session.recorder.autoPaused {
                Text("PAUSE AUTO").font(.caption2.weight(.bold)).foregroundStyle(.yellow)
            }
            if let g {
                content(g)
            } else {
                ProgressView()
                Text(session.locationError ?? "Recherche GPS…")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(background(g).ignoresSafeArea())
        .animation(.easeInOut(duration: 0.3), value: g?.offRoute)
    }

    @ViewBuilder private func content(_ g: GuideState) -> some View {
        if g.arrived {
            Image(systemName: "flag.checkered").font(.system(size: 44, weight: .bold))
            Text("Arrivée !").font(.title2.bold())
        } else if g.offRoute {
            let rot = g.rejoinBearing - (g.heading ?? 0)
            Image(systemName: "arrow.up")
                .font(.system(size: 50, weight: .heavy))
                .rotationEffect(.degrees(rot))
                .animation(.easeInOut(duration: 0.5), value: rot)
            Text("HORS ITINÉRAIRE").font(.caption2.weight(.bold))
            Text(Format.short(g.distToRoute)).font(.system(.title, design: .rounded, weight: .bold)).monospacedDigit()
            Text("Trace vers le \(Geo.cardinal(g.rejoinBearing))").font(.footnote)
        } else if g.wrongWay {
            Image(systemName: "arrow.uturn.down").font(.system(size: 48, weight: .heavy))
            Text("Mauvais sens").font(.title3.bold())
            Text("Fais demi-tour").font(.footnote)
        } else if let n = g.next {
            let far = g.distToNext > 1000
            Image(systemName: far ? Maneuver.straight.symbol : n.maneuver.symbol)
                .font(.system(size: 52, weight: .heavy))
            Text(Format.short(g.distToNext))
                .font(.system(size: 36, weight: .bold, design: .rounded))
                .monospacedDigit()
            Text(far ? "Tout droit" : n.text)
                .font(.footnote.weight(.medium))
                .multilineTextAlignment(.center)
                .lineLimit(2)
            if let then = g.then, !far, then.maneuver != .arrive {
                Label("puis", systemImage: then.maneuver.symbol)
                    .font(.caption2.weight(.semibold))
                    .padding(.horizontal, 8).padding(.vertical, 2)
                    .background(.white.opacity(0.2), in: Capsule())
            }
            let urgent = background(g) == .trailGreenDeep
            ProgressView(value: min(1, g.progress))
                .tint(urgent ? .white : .trailGreen)
                .padding(.horizontal, 20).padding(.top, 2)
            Text("Reste \(Format.km(g.remaining)) km")
                .font(.caption2)
                .foregroundStyle(.secondary)
                .monospacedDigit()
        }
    }

    private func background(_ g: GuideState?) -> Color {
        guard let g else { return .black }
        if g.arrived { return .green }
        if g.offRoute { return .red }
        if g.wrongWay { return .orange }
        if g.distToNext < 50, g.next?.maneuver != .arrive { return .trailGreenDeep }
        return .black
    }
}

// MARK: - Trace

struct TracePage: View {
    @Environment(NavigationSession.self) private var session
    @Environment(TileProvider.self) private var tiles
    @AppStorage("showMap") private var showMap = true
    @AppStorage("mapBackground") private var background = MapBackground.ign
    /// poignet baissé (Always On) : pas de carte, pour la batterie
    @Environment(\.isLuminanceReduced) private var dimmed
    @State private var zoom = 1
    private let radii = [150.0, 300.0, 700.0]

    var body: some View {
        if let track = session.track {
            let g = session.guide
            let map = showMap && !dimmed
            let position = session.fix.map { LatLon(lat: $0.lat, lon: $0.lon) }
            let target = g?.offRoute == true ? g?.nearest : nil
            ZStack {
                Group {
                    if map && background != .ign {
                        AppleTrackMap(track: track, recorded: session.recorded, position: position,
                                      heading: g?.heading, radius: radii[zoom], along: g?.along ?? 0,
                                      offRouteTarget: target)
                    } else {
                        TrackView(track: track, recorded: session.recorded, position: position,
                                  heading: g?.heading, mode: .follow(radius: radii[zoom]),
                                  along: g?.along ?? 0, offRouteTarget: target, showMap: map)
                    }
                }
                .ignoresSafeArea()
                .contentShape(Rectangle())
                .onTapGesture { zoom = (zoom + 1) % radii.count }
                if map {
                    // assombrit le haut pour garder l'heure lisible sur la carte claire
                    LinearGradient(colors: [.black.opacity(0.6), .clear], startPoint: .top, endPoint: .bottom)
                        .frame(height: 44)
                        .frame(maxHeight: .infinity, alignment: .top)
                        .ignoresSafeArea()
                        .allowsHitTesting(false)
                }
                VStack(spacing: 0) {
                    // instruction au-dessus de la carte, sous l'heure (façon Plans)
                    if let g { GuidanceBanner(g: g).padding(.horizontal, 4) }
                    Spacer(minLength: 0)
                    HStack(alignment: .bottom) {
                        Text("\(Int(radii[zoom])) m")
                            .font(.caption2.weight(.semibold))
                            .fixedSize()
                            .padding(.horizontal, 6).padding(.vertical, 2)
                            .background(.black.opacity(0.6), in: Capsule())
                        Spacer(minLength: 4)
                        if map && background == .ign {
                            Text(tiles.source.attribution)
                                .font(.system(size: 8))
                                .lineLimit(1)
                                .fixedSize()
                                .foregroundStyle(.black.opacity(0.7))
                                .padding(.horizontal, 3)
                                .background(.white.opacity(0.6), in: RoundedRectangle(cornerRadius: 3))
                        }
                    }
                    .padding(.horizontal, 10)
                }
                .allowsHitTesting(false)
            }
        }
    }
}

// MARK: - Statistiques

struct StatsPage: View {
    @Environment(NavigationSession.self) private var session

    var body: some View {
        let r = session.recorder, g = session.guide
        let ride = session.type == .ride
        // pas de ScrollView : il capterait le glissement vers la page suivante
        Grid(alignment: .leading, horizontalSpacing: 8, verticalSpacing: 8) {
            GridRow {
                StatCell(label: "Temps", value: Format.duration(r.movingTime))
                StatCell(label: "Distance", value: Format.km(r.distance), unit: "km")
            }
            GridRow {
                StatCell(label: ride ? "Vitesse" : "Allure", value: ride ? Format.speed(r.speed) : Format.pace(r.speed), unit: ride ? "km/h" : "/km")
                StatCell(label: "Cardio", value: session.heartRate.map { "\(Int($0))" } ?? "--", unit: "bpm")
            }
            if let g {
                GridRow {
                    StatCell(label: "Restant", value: Format.km(g.remaining), unit: "km")
                    StatCell(label: "D+ restant", value: "\(Int(g.remainingGain))", unit: "m")
                }
            }
            GridRow {
                StatCell(label: "D+ fait", value: "\(Int(r.elevation.gain))", unit: "m")
                StatCell(label: ride ? "Moy." : "Allure moy.", value: ride ? Format.speed(r.avgSpeed) : Format.pace(r.avgSpeed), unit: ride ? "km/h" : "/km")
            }
        }
        .padding(.horizontal, 4)
        .frame(maxHeight: .infinity)
    }
}

// MARK: - Commandes

struct ControlsPage: View {
    @Environment(NavigationSession.self) private var session
    @Environment(WatchConnector.self) private var connector
    @AppStorage("showMap") private var showMap = true
    @AppStorage("mapBackground") private var background = MapBackground.ign
    @State private var confirmEnd = false

    var body: some View {
        @Bindable var s = session
        VStack(spacing: 10) {
            HStack(spacing: 10) {
                if session.status == .running {
                    controlButton("Pause", systemImage: "pause.fill", color: .yellow) { session.pause() }
                } else {
                    controlButton("Reprendre", systemImage: "play.fill", color: .green) { session.resume() }
                }
                controlButton("Terminer", systemImage: "xmark", color: .red) { confirmEnd = true }
            }
            Toggle(isOn: $s.voiceEnabled) {
                Label("Voix", systemImage: session.voiceEnabled ? "speaker.wave.2.fill" : "speaker.slash.fill")
            }
            .font(.footnote)
            Toggle(isOn: $showMap) {
                Label("Carte", systemImage: showMap ? "map.fill" : "map")
            }
            .font(.footnote)
            if showMap {
                Button { background = background.next } label: {
                    Label(background.label, systemImage: "square.3.layers.3d")
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                .font(.footnote)
            }
            if session.simulated {
                Text("Mode simulation").font(.caption2).foregroundStyle(.secondary)
            }
        }
        .padding(.horizontal, 6)
        .confirmationDialog("Terminer l'activité ?", isPresented: $confirmEnd) {
            Button("Terminer", role: .destructive) {
                Task {
                    if let a = await session.end() { connector.send(a) }
                }
            }
            Button("Annuler", role: .cancel) {}
        }
    }

    private func controlButton(_ title: String, systemImage: String, color: Color, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            VStack(spacing: 4) {
                Image(systemName: systemImage).font(.title2)
                Text(title).font(.caption2)
            }
            .frame(maxWidth: .infinity, minHeight: 64)
        }
        .tint(color)
    }
}
