import { useEffect, useRef, useState } from "react";
import { GregorianDateTime, ImperialDateTime } from "imperial_calendar";
import { drawCalendarSvg } from "calendar_svg";
import { convertFromGregorian } from "../lib/conversion";
import { getBrowserGregorian } from "../lib/date";
import { Link } from "react-router-dom";

type NowState = {
  grdtLocal: GregorianDateTime;
  imdt: ReturnType<typeof convertFromGregorian>["imdt"];
  grdtTimezone: string;
};

function pad(num: number, length: number): string {
  return num.toString().padStart(length, "0");
}

function buildNowState(): NowState {
  const now = new Date();
  const utcNaive = new GregorianDateTime(
    now.getUTCFullYear(),
    now.getUTCMonth() + 1,
    now.getUTCDate(),
    now.getUTCHours(),
    now.getUTCMinutes(),
    now.getUTCSeconds(),
    now.getUTCMilliseconds(),
    null,
  );
  const grdtUtc = GregorianDateTime.fromUtcNaive(utcNaive, "+00:00");
  const { imdt: imdt } = convertFromGregorian(grdtUtc, "+00:00");
  const grdtLocal = getBrowserGregorian();
  const grdtTimezone = grdtLocal.timezone ?? "+00:00";
  return { grdtLocal, imdt, grdtTimezone };
}

function Clock({ initialState, onCalendarChange }: { initialState: NowState; onCalendarChange: (state: NowState) => void }) {
  const [nowState, setNowState] = useState(initialState);
  const calendarKey = useRef(`${initialState.imdt.year}/${initialState.imdt.month}/${initialState.grdtTimezone}`);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const next = buildNowState();
      setNowState(next);
      const nextKey = `${next.imdt.year}/${next.imdt.month}/${next.grdtTimezone}`;
      if (nextKey !== calendarKey.current) {
        calendarKey.current = nextKey;
        onCalendarChange(next);
      }
    }, 1000 / 60);
    return () => window.clearInterval(timer);
  }, [onCalendarChange]);

  return (
    <div className="time-grid">
      <article className="time-card time-card--mars">
        <div className="time-card__top"><span>火星 <span className="time-card__sub">帝國火星曆</span></span></div>
        <p className="time-card__date">{`${nowState.imdt.year}年 ${nowState.imdt.month}月 ${nowState.imdt.day}日`}</p>
        <p className="time-card__time">{`${pad(nowState.imdt.hour, 2)}:${pad(nowState.imdt.minute, 2)}:${pad(nowState.imdt.second, 2)}`}</p>
        <div className="time-card__bottom"><span>高天原標準時</span><span>{nowState.imdt.timezone ?? "+00:00"}</span></div>
      </article>
      <article className="time-card time-card--earth">
        <div className="time-card__top"><span>地球 <span className="time-card__sub">グレゴリオ曆</span></span></div>
        <p className="time-card__date">{`${nowState.grdtLocal.year}年 ${nowState.grdtLocal.month}月 ${nowState.grdtLocal.day}日`}</p>
        <p className="time-card__time">{`${pad(nowState.grdtLocal.hour, 2)}:${pad(nowState.grdtLocal.minute, 2)}:${pad(nowState.grdtLocal.second, 2)}`}</p>
        <div className="time-card__bottom"><span>お使ひの端末の時刻</span><span>{nowState.grdtTimezone}</span></div>
      </article>
    </div>
  );
}

export default function Home() {
  const [nowState, setNowState] = useState<NowState>(() => buildNowState());
  const [calendarSvg, setCalendarSvg] = useState<string>("");
  const [calendarLoading, setCalendarLoading] = useState<boolean>(false);
  const [calendarError, setCalendarError] = useState<string | null>(null);

  useEffect(() => {
    document.title = "帝國火星曆";
  }, []);

  useEffect(() => {
    let canceled = false;
    const loadCalendar = async () => {
      setCalendarLoading(true);
      setCalendarError(null);
      try {
        const svg = await drawCalendarSvg(nowState.imdt, nowState.grdtTimezone);
        if (!canceled) {
          setCalendarSvg(svg);
        }
      } catch (err) {
        if (!canceled) {
          setCalendarError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (!canceled) {
          setCalendarLoading(false);
        }
      }
    };
    void loadCalendar();
    return () => {
      canceled = true;
    };
  }, [nowState.imdt.year, nowState.imdt.month, nowState.grdtTimezone]);

  return (
    <section className="section home">
      <div className="container home-container">
        <header className="home-intro">
          <div>
            <p className="eyebrow"><span className="eyebrow-dot" /> 帝國火星曆</p>
            <h1>地球と火星の日時</h1>
            <p className="home-intro__description">グレゴリオ曆と帝國火星曆の日時を表示します。</p>
            <Link className="home-intro__link" to="/description">帝國火星曆に就て <span aria-hidden="true">↗</span></Link>
          </div>
          <div className="planet" aria-hidden="true">
            <img src={`${import.meta.env.BASE_URL}img/mars-illustration.svg`} alt="" />
          </div>
        </header>

        <div className="home-section-heading">
          <div><h2>現在の日時</h2></div>
        </div>
        <Clock initialState={nowState} onCalendarChange={setNowState} />
        <div className="home-action"><p>ほかの日時を調べたいときは</p><Link to="/transform">日時を變換する <span aria-hidden="true">→</span></Link></div>

        <div className="home-section-heading home-calendar-heading">
          <div><h2>今月の七曜表</h2><p className="home-section-description">帝國火星曆とグレゴリオ曆の日附を對照します。</p></div>
          <Link className="text-link" to="/calendar">ほかの月を見る <span aria-hidden="true">→</span></Link>
        </div>
        <div className="home-calendar">
          {calendarError && <div className="notification is-danger">{calendarError}</div>}
          {calendarLoading && <progress className="progress is-small is-primary" max="100" />}
          {calendarSvg && (
            <div className="calendar-svg-wrapper" role="region" tabIndex={0} aria-label="七曜表" dangerouslySetInnerHTML={{ __html: calendarSvg }} />
          )}
        </div>
      </div>
    </section>
  );
}
