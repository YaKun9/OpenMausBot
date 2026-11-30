import { useEffect, useRef, useState } from "react";
import { activeLocale, t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import type { HomeView, HomeBridge } from "../../electron/home-window.mjs";
import { cloudWorkText, useNow } from "@/lib/cloud-work";
import { CloudSetupSteps } from "./CloudSetupSteps";

const MACHINE: Record<string, LocaleKey> = {
  stopped: "cloudHome.stoppedTrial",
  "payment-problem": "cloudHome.paymentProblem",
  failed: "cloudHome.failed",
};
const UNREACHABLE: Record<string, LocaleKey> = { host: "cloudHome.unreachableHost", no_answer: "cloudHome.unreachable" };

/** A day as this person reads it: "November 1", with the year once it isn't this one. */
export function homeDay(at: number, now = Date.now()): string {
  const year = new Date(at).getFullYear() !== new Date(now).getFullYear();
  return new Intl.DateTimeFormat(activeLocale(), { day: "numeric", month: "long", ...(year ? { year: "numeric" } : {}) }).format(new Date(at));
}

/** The words for what the window is waiting on, and whether the person has anything to press. */
export function homeScreenText(view: HomeView | null, now = Date.now()): { title: string; body: string | null; reason: string | null; action: "retry" | null; busy: boolean } {
  // A team's Cloud is named; My Cloud keeps its own words.
  const name = view?.name ?? null;
  // An operation of the Admin's own has it down: what it is and when it is back, never "can't be reached"; nothing to press,
  // the window opens it by itself.
  if (view?.screen === "working") {
    const work = cloudWorkText(view.operation, now, name);
    return { title: work.title, body: [work.backup, work.when, t("cloudWork.reconnects")].filter(Boolean).join(" "), reason: work.bots, action: null, busy: true };
  }
  const named = (plain: LocaleKey, withName: LocaleKey) => (name ? t(withName, { name }) : t(plain));
  if (view?.screen === "setup") return { title: named("homeScreen.setup", "homeScreen.setupNamed"), body: t(view.slow ? "cloudHome.slow" : "homeScreen.setupBody"), reason: null, action: null, busy: true };
  if (view?.screen === "offline") return { title: named("homeScreen.offline", "homeScreen.offlineNamed"), body: t("homeScreen.offlineBack"), action: "retry", busy: false,
    reason: view.cause === "network" && view.host ? t("homeScreen.offlineNetwork", { host: view.host }) : view.cause && Object.hasOwn(UNREACHABLE, view.cause) ? t(UNREACHABLE[view.cause]!)
      : view.retryAt && view.retryAt > now ? t("homeScreen.offlineWait", { time: new Intl.DateTimeFormat(activeLocale(), { timeStyle: "short" }).format(new Date(view.retryAt)) }) : view.reason ?? null };
  if (view?.screen === "signin") return { title: named("homeScreen.offline", "homeScreen.offlineNamed"), body: null, reason: null, action: null, busy: false };
  if (view?.screen === "plan" && view.member && view.machine !== "failed") return { title: named("homeScreen.plan", "homeScreen.planNamed"), body: t("cloudHome.stoppedMember"), reason: null, action: null, busy: false };
  if (view?.screen === "plan") return { title: named("homeScreen.plan", "homeScreen.planNamed"), body: t(MACHINE[view.machine] ?? "cloudHome.failed"), reason: null, action: null, busy: false };
  // A Cloud the Admin's list says isn't running: what it is in plain words, with its one fitting action.
  if (view?.screen === "ended") return { title: named("cloudHome.ended", "cloudHome.endedNamed"), body: view.deleteAt ? t("cloudHome.endedFiles", { date: homeDay(view.deleteAt, now) }) : null,
    reason: null, action: null, busy: false };
  if (view?.screen === "checkout") return { title: named("cloudHome.checkout", "cloudHome.checkoutNamed"), body: null, reason: null, action: null, busy: false };
  if (view?.screen === "payment") return { title: named("cloudHome.payment", "cloudHome.paymentNamed"), body: null, reason: null, action: null, busy: false };
  if (view?.screen === "waking") return { title: t("homeScreen.waking"), body: null, reason: null, action: null, busy: true };
  if (view?.screen === "moving") return { title: named("homeScreen.moving", "homeScreen.movingNamed"), body: null, reason: null, action: null, busy: true };
  return { title: named("homeScreen.opening", "homeScreen.openingNamed"), body: null, reason: null, action: null, busy: true };
}



/** Remove from list on this screen: asked first, in plain words; then the window goes on without that Cloud. */
function RemoveFromList({ name, remove }: { name: string; remove: () => Promise<string> }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<"refused" | "failed" | null>(null);
  const confirm = () => {
    setBusy(true); setSaid(null);
    void remove().then((outcome) => { setBusy(false); if (outcome !== "removed" && outcome !== "gone") { setAsking(false); setSaid(outcome === "refused" ? "refused" : "failed"); } },
      () => { setBusy(false); setAsking(false); setSaid("failed"); });
  };
  return <div data-home-remove className="flex flex-col items-start gap-2">
    {asking
      ? <div role="alertdialog" aria-label={t("rail.remove")} className="flex flex-col gap-2 rounded-xl border border-hairline/70 bg-card/70 px-4 py-3">
        <p className="text-[13px] leading-relaxed text-ink">{t("rail.removeAsk", { name })}</p>
        <div className="flex gap-2">
          <button type="button" data-home-remove-confirm className="ui-button ui-button-primary" disabled={busy} onClick={confirm}>{t("rail.removeYes")}</button>
          <button type="button" className="ui-button" disabled={busy} onClick={() => setAsking(false)}>{t("rail.removeNo")}</button>
        </div>
      </div>
      : <button type="button" data-home-remove-ask className="text-[13px] text-ink-secondary underline-offset-2 hover:text-ink hover:underline" onClick={() => { setSaid(null); setAsking(true); }}>{t("rail.remove")}</button>}
    {said && <p role="alert" className="text-[13px] text-danger">{t(said === "refused" ? "rail.removeRefused" : "rail.removeFailed")}</p>}
  </div>;
}

export function HomeScreen({ bridge }: { bridge: HomeBridge }) {
  const [view, setView] = useState<HomeView | null>(null);
  const [failed, setFailed] = useState(false);
  // Try again is pressed once at a time: a held key or fast clicks never stack looks (main also keeps codes apart).
  const [trying, setTrying] = useState(false), pressing = useRef(false);
  useEffect(() => {
    let alive = true;
    const stop = bridge.onState((next) => setView(next));
    const again = () => { void bridge.retry().then((next) => { if (alive) setView(next); }).catch(() => {}); };
    // Landing here any way at all (this computer's frozen copy answers every page with this screen) asks main to open home.
    void bridge.state().then((next) => { if (alive) setView(next); }).catch(() => {}).then(again);
    window.addEventListener("online", again);
    window.addEventListener("focus", again);
    return () => { alive = false; stop(); window.removeEventListener("online", again); window.removeEventListener("focus", again); };
  }, [bridge]);
  // The working screen's words follow the clock ("taking longer than usual" once its usual time passed).
  const text = homeScreenText(view, useNow(view?.screen === "working"));
  const act = (action: () => Promise<unknown>) => { setFailed(false); void action().catch(() => setFailed(true)); };
  const retry = async () => {
    if (pressing.current) return;
    pressing.current = true; setTrying(true);
    try { setView(await bridge.retry(true)); }
    finally { pressing.current = false; setTrying(false); }
  };
  const removable = (view?.screen === "ended" || view?.screen === "payment") && view.removable === true && typeof bridge.remove === "function";
  return (
    <main data-home-screen={view?.screen ?? "opening"} className="flex min-h-screen items-center justify-center bg-app px-6 text-ink" style={{ WebkitAppRegion: "drag" } as React.CSSProperties}>
      <div className="flex w-full max-w-[420px] flex-col items-start gap-3" style={{ WebkitAppRegion: "no-drag" } as React.CSSProperties}>
        <p role="status" className="flex items-center gap-2 text-[20px] font-semibold">
          {text.busy && <span aria-hidden="true" className="size-3.5 shrink-0 animate-spin rounded-full border-2 border-hairline border-t-accent" />}
          {text.title}
        </p>
        {text.body && <p className="text-[14px] leading-relaxed text-ink-secondary">{text.body}</p>}
        {view?.screen === "setup" && <CloudSetupSteps step={view.step ?? "reserving"} />}
        {text.reason && <p data-home-reason className="text-[13px] leading-relaxed text-ink-secondary">{text.reason}</p>}
        {text.action === "retry" && <button type="button" data-home-action="retry" className="ui-button mt-2"
          disabled={trying} onClick={() => act(retry)}>{t("cloudHome.tryAgain")}</button>}
        {removable && <RemoveFromList name={view.name ?? t("cloudSetup.myCloud")} remove={() => bridge.remove!()} />}
        {failed && <p role="alert" className="text-[13px] text-danger">{t("cloudAccount.actionFailed")}</p>}
      </div>
    </main>
  );
}
