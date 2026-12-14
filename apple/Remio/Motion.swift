import SwiftUI

// Small motion rules shared by the app (docs/APPLE.md, Pohyb):
// - a click that succeeds answers with a short pulse, a state change of an icon crossfades with scale and blur;
// - what is done often, from the keyboard above all, does not animate beyond the icon swap;
// - Reduce Motion turns all of it off.

/// The completion circle of a task or subtask. A click draws the check mark in with a bounce and a ring that pulses
/// out of it, and the task is completed only after that, as a completed task leaves most lists at once and the
/// confirmation would not be seen; a change from elsewhere (keyboard, sync) is immediate and only swaps the symbol.
struct CheckCircle: View {
    let done: Bool
    var font: Font = .title3
    let toggle: () -> Void
    @State private var pulse = 0
    /// Clicked and shown as done, completed after the pulse.
    @State private var completing = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var shown: Bool { done || completing }

    var body: some View {
        Button {
            guard !completing else { return }
            if done || reduceMotion { toggle(); return }
            completing = true
            pulse += 1
            Task {
                try? await Task.sleep(for: .milliseconds(700))
                toggle()
                completing = false
            }
        } label: {
            Image(systemName: shown ? "checkmark.circle.fill" : "circle")
                .font(font)
                .foregroundStyle(shown ? AnyShapeStyle(.tint) : AnyShapeStyle(.secondary))
                .contentTransition(.symbolEffect(.replace))
                .symbolEffect(.bounce, options: .speed(1.4), value: pulse)
                .animation(reduceMotion ? nil : .snappy(duration: 0.22), value: shown)
                .background { PulseRing(trigger: pulse) }
                // the circle is small: the whole square around it takes the click (Fitts)
                .padding(6).contentShape(.rect).padding(-6)
        }
        .buttonStyle(.borderless)
        .accessibilityLabel(Text(shown ? "Mark as Not Completed" : "Mark as Completed"))
    }
}

/// A ring in the tint that grows out of its view and fades, once per change of `trigger`.
struct PulseRing: View {
    let trigger: Int

    private struct Value { var scale = 1.0, opacity = 0.0 }

    var body: some View {
        Circle().stroke(.tint, lineWidth: 1.5)
            .keyframeAnimator(initialValue: Value(), trigger: trigger) { ring, v in
                ring.scaleEffect(v.scale).opacity(v.opacity)
            } keyframes: { _ in
                KeyframeTrack(\.scale) {
                    LinearKeyframe(1, duration: 0)
                    SpringKeyframe(1.9, duration: 0.5, spring: .snappy)
                }
                KeyframeTrack(\.opacity) {
                    LinearKeyframe(0.7, duration: 0)
                    LinearKeyframe(0, duration: 0.5)
                }
            }
            .allowsHitTesting(false)
            .accessibilityHidden(true)
    }
}

/// A copy button that says Copied for a moment: the two labels crossfade with scale and blur, and the button keeps
/// the width of the longer one so nothing beside it moves.
struct CopyButton: View {
    let title: LocalizedStringKey
    var symbol: String? = "doc.on.doc"
    let action: () -> Void
    @State private var copied = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        Button {
            action()
            withAnimation(reduceMotion ? nil : .snappy(duration: 0.25)) { copied = true }
            Task {
                try? await Task.sleep(for: .seconds(1.6))
                withAnimation(reduceMotion ? nil : .snappy(duration: 0.25)) { copied = false }
            }
        } label: {
            ZStack {
                label(title, symbol).swapped(out: copied)
                label("Copied", symbol == nil ? nil : "checkmark").swapped(out: !copied)
            }
        }
        .accessibilityLabel(Text(copied ? "Copied" : title))
    }

    @ViewBuilder private func label(_ text: LocalizedStringKey, _ symbol: String?) -> some View {
        if let symbol { Label(text, systemImage: symbol) } else { Text(text) }
    }
}

extension View {
    /// One side of a crossfade with scale and blur: hidden (`out`) it is smaller, blurred and transparent.
    func swapped(out: Bool) -> some View {
        opacity(out ? 0 : 1).scaleEffect(out ? 0.8 : 1).blur(radius: out ? 3 : 0)
    }
}
