import type * as React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { data } from './data';

type Screen = 'scr1' | 'quiz' | 'scr2' | 'scr3' | 'scr4' | 'scr4b' | 'scr5' | 'scr6' | 'scr6b' | 'scr7';
type ScriptId = 'liuyuanju' | 'shiyuzhe';
type Direction = 'host' | 'artisan' | 'explorer' | 'gardener';

const d = data as any;

function cls(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(' ');
}

function assetPath(rel: string) {
  const base = import.meta.env.BASE_URL || '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}assets/${rel.replace(/^\/+/, '')}`;
}

function bgmAssetPath(file: string) {
  if (!file) return '';
  if (file.startsWith('/') || file.startsWith('http')) return file;
  return assetPath(`bgm/${file}`);
}

function qwenTtsAssetPath(scriptId: ScriptId, actNo: number) {
  return assetPath(`tts/${scriptId}_act${actNo}.wav`);
}

const managedAudioElements = new Set<HTMLAudioElement>();

function trackManagedAudio(audio: HTMLAudioElement) {
  managedAudioElements.add(audio);
  return audio;
}

function stopManagedAudio(audio: HTMLAudioElement) {
  audio.pause();
  try {
    audio.currentTime = 0;
  } catch {
    // Some media elements cannot seek until metadata has loaded.
  }
  audio.removeAttribute('src');
  audio.load();
  managedAudioElements.delete(audio);
}

function stopAllManagedAudio() {
  [...managedAudioElements].forEach((audio) => stopManagedAudio(audio));
  document.querySelectorAll('audio').forEach((audio) => {
    audio.pause();
    try {
      audio.currentTime = 0;
    } catch {
      // Ignore non-seekable audio elements during page transitions.
    }
  });
  window.speechSynthesis?.cancel();
}

const sampleClipOrder = ['clip_2', 'clip_3', 'clip_1', 'clip_4'];

function clipOrderForScript(scriptId: ScriptId, editmatch?: any) {
  const order = editmatch?.clipOrder || d.editmatches?.[scriptId]?.clipOrder;
  return Array.isArray(order) && order.length ? order : sampleClipOrder;
}

function uploadAssignmentsFor(scriptId: ScriptId, editmatch: any, materialFiles: any[] = []) {
  const clipOrder = clipOrderForScript(scriptId, editmatch);
  return materialFiles.slice(0, clipOrder.length).map((file: any, idx: number) => {
    const clip = clipOrder[idx];
    const act = editmatch?.acts?.find((item: any) => item.clip === clip) || editmatch?.acts?.[idx] || {};
    return {
      file,
      clip,
      actNo: act.act || idx + 1,
      actName: act.actName || `第 ${idx + 1} 幕`,
    };
  });
}

function uploadMediaByClip(scriptId: ScriptId, editmatch: any, materialFiles: any[] = []) {
  return Object.fromEntries(uploadAssignmentsFor(scriptId, editmatch, materialFiles).map((item) => [item.clip, item.file]));
}

function uniqueList<T>(items: T[]) {
  return Array.from(new Set(items));
}

function getSharedRecognitionMatches(scriptId: ScriptId, materialClips: string[], materialFiles: any[], stationIdx: number) {
  const stations = d.stationRecognition.scripts[scriptId].stations;
  const autoassign = d.batchAutoassign.byScript[scriptId] || [];
  const matches = materialClips
    .map((clip) => {
      const assigned = autoassign.find((item: any) => item.clip === clip);
      const station = stations.find((item: any) => item.idx === assigned?.actNo);
      return station ? { ...station, sourceClip: clip, sourceKind: 'sample' } : null;
    })
    .filter(Boolean);
  if (materialFiles.length) {
    uploadAssignmentsFor(scriptId, d.editmatches[scriptId], materialFiles).forEach((assignment: any, idx: number) => {
      const station = stations.find((item: any) => item.idx === assignment.actNo) || stations[idx];
      if (!matches.some((item: any) => item.idx === station.idx)) {
        matches.push({ ...station, sourceClip: assignment.file.name, sourceKind: 'upload', sourceAssignedClip: assignment.clip });
      }
    });
  }
  if (!matches.length) {
    const fallback = stations.find((item: any) => item.idx === stationIdx) || stations[0];
    return [{ ...fallback, sourceClip: clipOrderForScript(scriptId)[stationIdx - 1], sourceKind: 'fallback' }];
  }
  return matches.sort((a: any, b: any) => a.idx - b.idx);
}

function App() {
  const [screen, setScreen] = useState<Screen>('scr1');
  const [scriptId, setScriptId] = useState<ScriptId>('liuyuanju');
  const [direction, setDirection] = useState<Direction>('host');
  const [selectedGender, setSelectedGender] = useState('female');
  const [roleId, setRoleId] = useState('role_xu');
  const [stationIdx, setStationIdx] = useState(1);
  const [quizRecommendation, setQuizRecommendation] = useState<any>(null);
  const [materialClips, setMaterialClips] = useState<string[]>([]);
  const [materialFiles, setMaterialFiles] = useState<any[]>([]);
  const [toast, setToast] = useState('');
  const [roleDraft, setRoleDraft] = useState({ category: 'host', roleId: 'role_xu', customName: '' });
  const [editOverride, setEditOverride] = useState<any>(null);

  const roles = useMemo(() => {
    const allRoles = [
      ...d.scripts.liuyuanju.roles,
      ...d.scripts.shiyuzhe.roles,
      ...d.roleRecommend.extraRoles,
    ];
    return Object.fromEntries(allRoles.map((role: any) => [role.id, role]));
  }, []);

  const script = d.scripts[scriptId];
  const guide = d.guides[direction === 'artisan' ? 'artisan' : 'host'];
  const recognition = d.stationRecognition.scripts[scriptId].stations.find((item: any) => item.idx === stationIdx);
  const editmatch = d.editmatches[scriptId];
  const displayRole = roles[roleDraft.roleId] || roles[roleId] || roles[script.defaultRole];
  const displayRoleName = roleDraft.customName.trim() || displayRole?.name || '徐东园小姐';

  function showToast(message: string) {
    setToast(message);
    window.setTimeout(() => setToast(''), 1800);
  }

  function resetForScript(nextScript: ScriptId) {
    const next = d.scripts[nextScript];
    setScriptId(nextScript);
    setDirection(next.direction);
    setStationIdx(1);
    setSelectedGender(next.voiceLines[0]?.gender || 'female');
    setRoleId(next.defaultRole);
    const nextCategory = next.direction === 'artisan' ? 'artisan' : 'host';
    setRoleDraft({ category: nextCategory, roleId: next.defaultRole, customName: '' });
    setEditOverride(null);
  }

  function openScript(nextScript: ScriptId, nextScreen: Screen = 'scr2') {
    resetForScript(nextScript);
    setScreen(nextScreen);
  }

  function directionToScript(entry: any) {
    if (!entry.scriptId) {
      showToast('该剧本筹备中，先看看主榜');
      setQuizRecommendation({ direction: 'explorer', persona: '寻径人', scriptId: null });
      setScreen('scr2');
      return;
    }
    openScript(entry.scriptId, 'scr2');
  }

  function roleByCategory(category: string) {
    const pool = d.roleRecommend.categories.find((item: any) => item.id === category)?.roles || [];
    return pool.map((id: string) => roles[id]).filter(Boolean);
  }

  function categoryForRole(id: string) {
    const extra = d.roleRecommend.extraRoles.find((role: any) => role.id === id);
    if (extra?.category) return extra.category;
    return 'host';
  }

  function roleRecommendationForTags(tags: string[]) {
    const hit = tags.find((tag) => d.roleRecommend.byStationTag[tag]);
    const scriptDefault = scriptId === 'shiyuzhe'
      ? { role: 'role_mason', category: 'artisan', reason: '当前是造园手法链路，工匠视角更适合讲清空间逻辑' }
      : d.roleRecommend.default;
    const rec = hit ? d.roleRecommend.byStationTag[hit] : scriptDefault;
    return {
      ...rec,
      category: rec.category || categoryForRole(rec.role),
    };
  }

  useEffect(() => {
    if (screen !== 'scr5') return;
    const matches = getSharedRecognitionMatches(scriptId, materialClips, materialFiles, stationIdx);
    const rec = roleRecommendationForTags(uniqueList(matches.flatMap((item: any) => item.resultTags || [])));
    setRoleDraft({ category: rec.category, roleId: rec.role, customName: '' });
  }, [screen, stationIdx, scriptId, materialClips, materialFiles]);

  useEffect(() => {
    return () => {
      stopAllManagedAudio();
    };
  }, [screen]);

  useEffect(() => {
    document.querySelector('.phone-screen')?.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [screen]);

  const ctx = {
    screen,
    setScreen,
    scriptId,
    script,
    direction,
    setDirection,
    stationIdx,
    setStationIdx,
    selectedGender,
    setSelectedGender,
    roleId,
    setRoleId,
    roles,
    roleDraft,
    setRoleDraft,
    displayRole,
    displayRoleName,
    guide,
    recognition,
    editmatch,
    editOverride,
    setEditOverride,
    materialClips,
    setMaterialClips,
    materialFiles,
    setMaterialFiles,
    quizRecommendation,
    setQuizRecommendation,
    openScript,
    resetForScript,
    showToast,
    roleByCategory,
    roleRecommendationForTags,
  };

  return (
    <div className="app-shell">
      <PhoneFrame toast={toast}>
        {screen === 'scr1' && <Scr1 ctx={ctx} onPickDirection={directionToScript} />}
        {screen === 'quiz' && <QuizScreen ctx={ctx} />}
        {screen === 'scr2' && <Scr2 ctx={ctx} />}
        {screen === 'scr3' && <Scr3 ctx={ctx} />}
        {screen === 'scr4' && <Scr4 ctx={ctx} />}
        {screen === 'scr4b' && <Scr4B ctx={ctx} />}
        {screen === 'scr5' && <Scr5 ctx={ctx} />}
        {screen === 'scr6' && <Scr6 ctx={ctx} />}
        {screen === 'scr6b' && <Scr6B ctx={ctx} />}
        {screen === 'scr7' && <Scr7 ctx={ctx} />}
      </PhoneFrame>
    </div>
  );
}

function PhoneFrame({ children, toast }: { children: React.ReactNode; toast: string }) {
  return (
    <div className="phone-frame">
      <div className="status-bar">
        <span>18:04</span>
        <span>5G  82%</span>
      </div>
      <main className="phone-screen">{children}</main>
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

function Header({
  title,
  subtitle,
  onBack,
  action,
}: {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  action?: React.ReactNode;
}) {
  return (
    <div className="header">
      <button className="icon-button" type="button" onClick={onBack} aria-label="返回">
        ‹
      </button>
      <strong className={subtitle ? 'header-title-stack' : undefined}>
        {title}
        {subtitle && <span>{subtitle}</span>}
      </strong>
      <div className="header-action">{action}</div>
    </div>
  );
}

function PrimaryButton({
  children,
  onClick,
  variant = 'primary',
  disabled,
}: {
  children: React.ReactNode;
  onClick?: () => void;
  variant?: 'primary' | 'secondary' | 'ghost';
  disabled?: boolean;
}) {
  return (
    <button className={cls('btn', `btn-${variant}`)} type="button" onClick={onClick} disabled={disabled}>
      {children}
    </button>
  );
}

function TagChip({ children, tone = 'neutral' }: { children: React.ReactNode; tone?: 'neutral' | 'red' | 'green' | 'gold' }) {
  return <span className={cls('tag-chip', `tag-${tone}`)}>{children}</span>;
}

function RoleAvatar({
  roleId,
  size = 48,
  badge,
  ring,
}: {
  roleId: string;
  size?: number;
  badge?: 'claimed' | 'available' | 'done' | null;
  ring?: 'gold' | 'white' | null;
}) {
  const rel = d.assets.avatars[roleId] || d.assets.avatars.role_xu;
  return (
    <div className={cls('role-avatar', ring && `ring-${ring}`)} style={{ width: size, height: size }}>
      <img src={assetPath(rel)} alt={roleId} />
      {badge && <span className={cls('avatar-badge', badge)}>{badge === 'done' ? '✓' : badge === 'claimed' ? '已领' : '可领'}</span>}
    </div>
  );
}

function ScriptCover({ file, className = '' }: { file: string; className?: string }) {
  return <img className={cls('cover-img', className)} src={assetPath(d.assets.covers[file])} alt={file} />;
}

function ClipPoster({ clip, className = '' }: { clip: string; className?: string }) {
  const meta = d.assets.clips[clip] || d.assets.clips.clip_2;
  return <img className={cls('clip-poster', className)} src={assetPath(meta.poster)} alt={meta.label} />;
}

function ClipMedia({ act, className = '' }: { act: any; className?: string }) {
  const media = act?.sourceMedia;
  const fallbackClip = act?.clip || 'clip_2';
  if (media?.url) {
    if (media.isVideo) {
      return (
        <video
          key={`${act.act}-${media.id}`}
          className={cls('clip-poster', className)}
          src={media.url}
          muted
          playsInline
          autoPlay
          loop
          preload="metadata"
          aria-label={media.name}
        />
      );
    }
    return <img key={`${act.act}-${media.id}`} className={cls('clip-poster', className)} src={media.url} alt={media.name} />;
  }
  return <ClipPoster clip={fallbackClip} className={className} />;
}

function SectionTitle({ title, sub }: { title: string; sub?: string }) {
  return (
    <div className="section-title">
      <h2>{title}</h2>
      {sub && <p>{sub}</p>}
    </div>
  );
}

function Scr1({ ctx, onPickDirection }: { ctx: any; onPickDirection: (entry: any) => void }) {
  const poiRows = [
    { icon: '◷', label: '开放时间', value: '07:30-17:30（17:00停止入园）' },
    { icon: '⌁', label: '距离', value: '距您 2.6km · 驾车 12分钟' },
    { icon: '☎', label: '电话', value: '0512-6533 7937' },
    { icon: '⌖', label: '地址', value: '苏州市姑苏区留园路338号' },
  ];

  return (
    <div className="screen douyin-home">
      <div className="search-top">
        <button className="icon-button" type="button">‹</button>
        <div className="search-pill"><span>⌕</span> 留园</div>
        <button className="icon-button" type="button">↗</button>
      </div>
      <section className="poi-hero">
        <img className="hero-img" src={assetPath(d.assets.entry['hero_liuyuan.jpg'])} alt="留园" />
        <div className="hero-copy">
          <h1>留园</h1>
          <p>⌖ 苏州市姑苏区留园路338号</p>
          <strong>4.8★ · 1.2万条评价</strong>
        </div>
      </section>
      <div className="poi-detail-card">
        {poiRows.map((row) => (
          <div className="poi-detail-row" key={row.label}>
            <span className="poi-icon">{row.icon}</span>
            <b>{row.label}</b>
            <em>{row.value}</em>
            <span className="poi-arrow">›</span>
          </div>
        ))}
      </div>
      <div className="tabs">
        {['团购', '笔记', '视频'].map((tab) => <span key={tab}>{tab}</span>)}
        <span className="active">空间剧本 <b>NEW</b></span>
      </div>
      <div className="title-row">
        <SectionTitle title="空间剧本·优选玩法" sub="让文化活起来，在空间里玩起来" />
        <button className="text-link" type="button" onClick={() => ctx.setScreen('quiz')}>
          不确定玩什么？测一测 ›
        </button>
      </div>
      <div
        className="spaceplay-showcase"
        role="button"
        tabIndex={0}
        onClick={() => ctx.openScript('liuyuanju', 'scr2')}
        onKeyDown={(event) => event.key === 'Enter' && ctx.openScript('liuyuanju', 'scr2')}
      >
        <img className="showcase-map" src={assetPath(d.assets.map['banner_liuyuan_map.png'])} alt="SpacePlay 留园地图" />
        <div className="showcase-copy">
          <h2>SpacePlay · 空间剧场</h2>
          <p>在留园，开启你的沉浸式探索</p>
        </div>
        <div className="showcase-entry-row">
          {d.directions.map((entry: any, idx: number) => (
            <button
              className="showcase-entry-card"
              key={entry.id}
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onPickDirection(entry);
              }}
            >
              <img src={assetPath(d.assets.entry[entry.cover])} alt={entry.entryTitle} />
              <div>
                <h3>{entry.entryTitle.replace('·', '·\n')}</h3>
                <TagChip tone={idx === 0 ? 'red' : idx === 1 ? 'green' : 'gold'}>{entry.genre}</TagChip>
              </div>
            </button>
          ))}
        </div>
      </div>
      <div className="dots"><span className="on" /><span /><span /></div>
    </div>
  );
}

function QuizScreen({ ctx }: { ctx: any }) {
  const quiz = d.quizGardenPersona;
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<any[]>([]);
  const [selected, setSelected] = useState('');
  const [result, setResult] = useState<any>(null);
  const question = quiz.questions[step];

  function selectOption(option: any) {
    const nextAnswers = [...answers.filter((item) => item.q !== question.id), { q: question.id, option }];
    setAnswers(nextAnswers);
    setSelected(option.id);
    if (step < quiz.questions.length - 1) {
      window.setTimeout(() => {
        setSelected('');
        setStep(step + 1);
      }, 260);
    }
  }

  function reveal() {
    const scores: Record<string, number> = { host: 0, artisan: 0, explorer: 0 };
    answers.forEach(({ option }) => {
      Object.entries(option.w).forEach(([key, value]) => {
        scores[key] += Number(value);
      });
    });
    const winner = quiz.tiebreak.reduce((best: string, key: string) => (scores[key] > scores[best] ? key : best), 'host');
    const hit = quiz.results[winner];
    setResult(hit);
    ctx.setQuizRecommendation(hit);
  }

  function enterWithResult() {
    if (result?.scriptId) {
      ctx.openScript(result.scriptId, 'scr2');
    } else {
      ctx.setScreen('scr2');
    }
  }

  return (
    <div className="screen quiz-screen">
      <Header title={quiz.title} onBack={() => ctx.setScreen('scr1')} action={<button className="text-link" type="button" onClick={() => ctx.setScreen('scr2')}>跳过 ›</button>} />
      {!result ? (
        <>
          <div className="progress-dots">
            {quiz.questions.map((_: any, idx: number) => <span key={idx} className={idx <= step ? 'on' : ''} />)}
          </div>
          <div className="question-card">
            <span className="eyebrow">Q{step + 1} / {quiz.questions.length}</span>
            <h1>{question.text}</h1>
            <div className="option-stack">
              {question.options.map((option: any) => (
                <button
                  className={cls('option-card', selected === option.id && 'selected')}
                  key={option.id}
                  type="button"
                  onClick={() => selectOption(option)}
                >
                  <b>{option.id.toUpperCase()}</b>
                  <span>{option.text}</span>
                </button>
              ))}
            </div>
          </div>
          {step === quiz.questions.length - 1 && (
            <PrimaryButton onClick={reveal} disabled={answers.length < quiz.questions.length}>
              揭晓我的园林人格
            </PrimaryButton>
          )}
        </>
      ) : (
        <div className="result-card">
          <span className="eyebrow">为你命中</span>
          <h1>{result.persona}</h1>
          <p>{result.portrait}</p>
          <div className="recommend-play">
            <span>{result.play}</span>
            {!result.scriptId && <small>该剧本筹备中，先带你看看主榜</small>}
          </div>
          <PrimaryButton onClick={enterWithResult}>带这个人格去入戏 ›</PrimaryButton>
        </div>
      )}
    </div>
  );
}

function Scr2({ ctx }: { ctx: any }) {
  const hostScript = d.scripts.liuyuanju;
  const artisanScript = d.scripts.shiyuzhe;
  const rec = ctx.quizRecommendation;
  return (
    <div className="screen">
      <Header title="空间剧本" onBack={() => ctx.setScreen('scr1')} action={<span className="search-mini">⌕</span>} />
      {rec && (
        <button
          className="recommend-strip"
          type="button"
          onClick={() => rec.scriptId && ctx.openScript(rec.scriptId, 'scr3')}
        >
          为你推荐：{rec.play || rec.persona}
        </button>
      )}
      <div className="map-card">
        <div className="map-head">
          <b>留园·空间热度</b>
          <span>{d.scenesLiuyuan.liveLabel} ›</span>
        </div>
        <div className="map-wrap">
          <img src={assetPath(d.assets.map[d.scenesLiuyuan.mapImage])} alt="留园热度地图" />
          {d.scenesLiuyuan.hotspots.map((spot: any) => <PulseHotspot key={spot.id} spot={spot} />)}
        </div>
      </div>
      <SectionTitle title="优秀空间剧本榜" />
      <ScriptRankCard
        script={hostScript}
        highlighted={rec?.scriptId === 'liuyuanju' || ctx.scriptId === 'liuyuanju'}
        rank="榜首"
        button="去入戏"
        onClick={() => ctx.openScript('liuyuanju', 'scr3')}
      />
      <ScriptRankCard
        script={artisanScript}
        highlighted={rec?.scriptId === 'shiyuzhe' || ctx.scriptId === 'shiyuzhe'}
        rank="第二"
        button="进入"
        onClick={() => ctx.openScript('shiyuzhe', 'scr3')}
      />
      <button className="stub-card" type="button" onClick={() => ctx.showToast('园林秘境·时光之门筹备中')}>
        <span>园林秘境·时光之门</span>
        <small>寻宝冒险 · 敬请期待 ›</small>
      </button>
      <SectionTitle title="正在领的角色" sub={`${hostScript.ratioLabel} · 已领 ${hostScript.claimedLabel_list}`} />
      <div className="avatar-row">
        {hostScript.roles.filter((role: any) => role.id !== 'role_teller').map((role: any) => (
          <RoleAvatar key={role.id} roleId={role.id} size={58} badge={role.status === 'taken' ? 'claimed' : 'available'} />
        ))}
      </div>
    </div>
  );
}

function PulseHotspot({ spot }: { spot: any }) {
  return (
    <div
      className={cls('hotspot', spot.active ? 'active' : 'idle')}
      style={{ left: `${spot.x * 100}%`, top: `${spot.y * 100}%` }}
      aria-label={spot.name || '热度点'}
    />
  );
}

function ScriptRankCard({ script, highlighted, rank, button, onClick }: { script: any; highlighted: boolean; rank: string; button: string; onClick: () => void }) {
  return (
    <div className={cls('script-card', highlighted && 'highlighted')}>
      <ScriptCover file={script.cover} />
      <div className="script-card-body">
        <div className="between">
          <TagChip tone={rank === '榜首' ? 'red' : 'green'}>{rank}</TagChip>
          <span className="muted">角色 {script.claimedLabel_list} 已领</span>
        </div>
        <h3>{script.title}</h3>
        <p>{script.subtitle}</p>
        <div className="chip-row">{script.tags.map((tag: string) => <TagChip key={tag}>{tag}</TagChip>)}</div>
        <PrimaryButton onClick={onClick}>{button}</PrimaryButton>
      </div>
    </div>
  );
}

function Scr3({ ctx }: { ctx: any }) {
  const script = ctx.script;
  const selectedLine = script.voiceLines.find((line: any) => line.gender === ctx.selectedGender) || script.voiceLines[0];
  const unavailable = script.roles.filter((role: any) => role.status !== 'available');

  function continueToCapture() {
    ctx.setRoleId(selectedLine.role);
    ctx.setRoleDraft({
      category: script.direction === 'artisan' ? 'artisan' : 'host',
      roleId: selectedLine.role,
      customName: '',
    });
    ctx.setScreen('scr4');
  }

  return (
    <div className="screen">
      <Header title="选择身份" onBack={() => ctx.setScreen('scr2')} />
      <div className="top-script-card">
        <ScriptCover file={script.cover} />
        <div>
          <h2>{script.title}</h2>
          <p>{script.subtitle}</p>
          <div className="chip-row">{script.tags.map((tag: string) => <TagChip key={tag}>{tag}</TagChip>)}</div>
          <span className="muted">{script.ratioLabel} · 已领 {script.claimedLabel_select}</span>
        </div>
      </div>
      <SectionTitle title="你想以什么身份入戏？" sub="先选一条声线，再进入可领取角色" />
      <div className="voice-stack">
        {script.voiceLines.map((line: any) => {
          const role = ctx.roles[line.role];
          return (
            <button
              key={line.gender}
              type="button"
              className={cls('voice-card', ctx.selectedGender === line.gender && 'selected')}
              onClick={() => ctx.setSelectedGender(line.gender)}
            >
              <img src={assetPath(d.assets.portraits[line.portrait])} alt={line.label} />
              <div>
                <div className="between">
                  <b>{line.label}</b>
                  {line.recommended && <TagChip tone="red">推荐</TagChip>}
                </div>
                <h3>可领取角色：{role?.name}</h3>
                <p>{line.persona} ｜ 主战场：{line.field}</p>
                <TagChip tone="green">可领</TagChip>
                <small>{line.hook}</small>
              </div>
            </button>
          );
        })}
      </div>
      <div className="unavailable">
        <b>当前不可领</b>
        {unavailable.map((role: any) => (
          <span key={role.id}>{role.name} · {role.status === 'ensemble_only' ? '群像专用' : '已被领取'}</span>
        ))}
      </div>
      <PrimaryButton onClick={continueToCapture}>继续·去选角色</PrimaryButton>
      <p className="footnote">选择后仅展示性别符合且状态可领的角色；工匠视角直接进入采集。</p>
    </div>
  );
}

function Scr4({ ctx }: { ctx: any }) {
  const guide = ctx.guide;
  const stop = guide.stops.find((item: any) => item.idx === ctx.stationIdx);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const albumInputRef = useRef<HTMLInputElement>(null);
  const materialClips = ctx.materialClips || [];
  const materialFiles = ctx.materialFiles || [];
  const hasUploads = materialClips.length > 0 || materialFiles.length > 0;
  const clipOrder = clipOrderForScript(ctx.scriptId, ctx.editmatch);
  const routeStops = guide.stops.map((item: any) => ({
    ...item,
    done: materialClips.includes(clipOrder[item.idx - 1]) || materialFiles.length > 0,
  }));
  const activeHotspots = d.scenesLiuyuan.hotspots.filter((spot: any) => spot.active);
  const routeHotspots = routeStops
    .map((routeStop: any) => ({
      routeStop,
      spot: activeHotspots.find((spot: any) => spot.id === routeStop.nodeId),
    }))
    .filter((item: any) => item.spot);
  const completedCount = routeStops.filter((item: any) => item.done).length;

  function uploadMock() {
    ctx.setMaterialClips(uniqueList([...materialClips, ...clipOrder]));
    ctx.showToast('已放入 4 段示例素材，AI 将按共享素材库识别');
  }

  function addRealFiles(files: FileList | null) {
    if (!files?.length) return;
    const nextFiles = Array.from(files).map((file) => ({
      id: `${file.name}-${file.size}-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      name: file.name,
      size: file.size,
      type: file.type || 'video/*',
      url: URL.createObjectURL(file),
      isVideo: (file.type || '').startsWith('video/'),
    }));
    ctx.setMaterialFiles([...materialFiles, ...nextFiles]);
    ctx.showToast(`已加入共享素材库 ${nextFiles.length} 段素材`);
  }

  function removeRealFile(id: string) {
    const target = materialFiles.find((item: any) => item.id === id);
    if (target?.url) URL.revokeObjectURL(target.url);
    ctx.setMaterialFiles(materialFiles.filter((item: any) => item.id !== id));
  }

  function submitStation() {
    if (!hasUploads) {
      ctx.showToast('先使用示例素材、现场拍摄或相册选择');
      return;
    }
    ctx.setScreen('scr5');
  }

  return (
    <div className="screen guide-capture-screen">
      <Header title={ctx.displayRoleName} subtitle="素材采集" onBack={() => ctx.setScreen('scr3')} />
      <input ref={cameraInputRef} className="hidden-file" type="file" accept="video/*" capture="environment" onChange={(event) => addRealFiles(event.target.files)} />
      <input ref={albumInputRef} className="hidden-file" type="file" accept="video/*,image/*" multiple onChange={(event) => addRealFiles(event.target.files)} />

      <div className="guide-hero-card">
        <div className="guide-hero-main">
          <ScriptCover file={ctx.script.cover} />
          <div>
            <b>{ctx.script.title.replace('：', ' · ')}</b>
            <p>{ctx.script.subtitle}</p>
            <span>任务 {ctx.stationIdx}/4</span>
            <p className="guide-field">主战场：{ctx.displayRole?.field || '古木交柯 · 漏窗'}</p>
          </div>
        </div>
        <div className="guide-hero-bg" />
      </div>
      <button className="batch-entry" type="button" onClick={() => ctx.setScreen('scr4b')}>
        我已经拍好了 · 批量上传 N 段，一键成片 ›
      </button>

      <SectionTitle title="空间步骤" />
      <section className="route-guide-card compact-route">
        <div className="route-map mini">
          <img src={assetPath(d.assets.map[d.scenesLiuyuan.mapImage])} alt="留园路线地图" />
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <polyline points="52,30 18,22 33,58 68,68" />
          </svg>
          {routeHotspots.map(({ routeStop, spot }: any) => (
            <button
              key={spot.id}
              className={cls('route-dot', routeStop.idx === ctx.stationIdx && 'active', routeStop.done && 'done')}
              type="button"
              style={{ left: `${spot.x * 100}%`, top: `${spot.y * 100}%` }}
              onClick={() => ctx.setStationIdx(routeStop.idx)}
              aria-label={`第 ${routeStop.idx} 站 ${routeStop.name}`}
            >
              {routeStop.idx}
            </button>
          ))}
        </div>
        <div className="route-guide-copy">
          <div>
            <span className="eyebrow">AI 按地图生成攻略</span>
            <h2>第 {stop.idx} 站 · {stop.name}</h2>
            <p>{stop.mustShoot}</p>
          </div>
          <TagChip tone="red">{completedCount}/4 已完成</TagChip>
        </div>
      </section>

      <div className="guide-checklist">
        {routeStops.map((item: any) => (
          <button
            type="button"
            key={item.idx}
            className={cls('guide-check-item', item.idx === ctx.stationIdx && 'active', item.done && 'done')}
            onClick={() => ctx.setStationIdx(item.idx)}
          >
            <span>{item.done ? '✓' : item.idx}</span>
            <div>
              <b>第 {item.idx} 站 · {item.name}</b>
              <p>{item.mustShoot}</p>
            </div>
            <em>{item.idx === ctx.stationIdx ? '当前任务' : '›'}</em>
          </button>
        ))}
      </div>

      <AudioNarration stop={stop} scriptId={ctx.scriptId} stationIdx={ctx.stationIdx} />

      <section className="real-upload-card">
        <div className="upload-card-head">
          <div>
            <h2>上传本站素材</h2>
            <p>第 1-4 站共用这一个素材库，AI 会自动匹配多个片段</p>
          </div>
          <TagChip tone={hasUploads ? 'green' : 'gold'}>{hasUploads ? '已添加' : '待上传'}</TagChip>
        </div>
        <div className="upload-actions strategy">
          <PrimaryButton variant="secondary" onClick={uploadMock}>▣ 示例素材</PrimaryButton>
          <PrimaryButton variant="secondary" onClick={() => cameraInputRef.current?.click()}>⌖ 现场拍摄</PrimaryButton>
        </div>
        <button className="real-drop-zone" type="button" onClick={() => albumInputRef.current?.click()}>
          <b>＋ 相册选择</b>
          <span>一次选多段；素材只在浏览器本地预览，不上传服务器</span>
        </button>
        <div className="real-upload-grid">
          {materialFiles.map((file: any) => (
            <div className="real-upload-item" key={file.id}>
              {file.isVideo ? <video src={file.url} muted playsInline controls /> : <img src={file.url} alt={file.name} />}
              <button type="button" onClick={() => removeRealFile(file.id)}>×</button>
              <b>{file.name}</b>
              <span>{Math.max(1, Math.round(file.size / 1024 / 1024))} MB</span>
            </div>
          ))}
          {materialClips.map((clip: string) => <ClipThumb key={clip} clip={clip} />)}
        </div>
      </section>

      <div className="capture-next-card">
        <div>
          <b>提交后进入 AI 识别</b>
          <p>系统会读取共享素材库，匹配第 1-4 站的多个素材、剧本幕次和成片身份。</p>
        </div>
        <ol>
          <li className={hasUploads ? 'ready' : ''}>素材就绪</li>
          <li>画面识别</li>
          <li>剧本匹配</li>
        </ol>
      </div>
      <PrimaryButton onClick={submitStation}>{hasUploads ? '提交并识别共享素材库' : '添加素材后提交'}</PrimaryButton>
      <p className="footnote">共享素材库可覆盖第 1-4 站，AI 会统一识别后推荐剧本片段。</p>
    </div>
  );
}

function AudioNarration({ stop, scriptId, stationIdx }: { stop: any; scriptId: ScriptId; stationIdx: number }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const audioRunRef = useRef(0);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const stationAudioKey = d.audioLibrary.stationMusic[scriptId][String(stationIdx)];
  const stopAudioKey = stop.musicId ? (d.audioLibrary.aliases[stop.musicId] || stop.musicId) : stationAudioKey;
  const audioKey = d.audioLibrary.library[stopAudioKey] ? stopAudioKey : stationAudioKey;
  const fileName = d.audioLibrary.library[audioKey];
  const audioSrc = assetPath(`bgm/${fileName}`);
  const lines = stop.narration.split(/[。；;]+/).map((line: string) => line.trim()).filter(Boolean);
  const progress = duration ? Math.min(100, (currentTime / duration) * 100) : 0;
  const activeLine = Math.min(Math.max(lines.length - 1, 0), Math.floor((progress / 100) * lines.length));

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const runId = audioRunRef.current + 1;
    audioRunRef.current = runId;
    setCurrentTime(0);
    setDuration(0);
    setPlaying(false);
    setAutoplayBlocked(false);
    audio.pause();
    audio.currentTime = 0;
    audio.load();
    const autoTimer = window.setTimeout(() => {
      audio.play()
        .then(() => {
          if (audioRunRef.current !== runId) {
            audio.pause();
            return;
          }
          setPlaying(true);
          setAutoplayBlocked(false);
        })
        .catch(() => {
          if (audioRunRef.current !== runId) return;
          setPlaying(false);
          setAutoplayBlocked(true);
        });
    }, 120);
    return () => {
      audioRunRef.current += 1;
      window.clearTimeout(autoTimer);
      audio.pause();
      try {
        audio.currentTime = 0;
      } catch {
        // Ignore non-seekable audio during page transitions.
      }
    };
  }, [audioSrc]);

  async function toggle() {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) {
      audio.pause();
      setPlaying(false);
      return;
    }
    try {
      await audio.play();
      setPlaying(true);
      setAutoplayBlocked(false);
    } catch {
      setAutoplayBlocked(true);
    }
  }

  function formatTime(value: number) {
    if (!Number.isFinite(value) || value <= 0) return '00:00';
    const minutes = Math.floor(value / 60);
    const seconds = Math.floor(value % 60);
    return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }

  return (
    <div className="audio-card strategy-audio">
      <audio
        ref={audioRef}
        src={audioSrc}
        preload="auto"
        autoPlay
        onLoadedMetadata={(event) => setDuration(event.currentTarget.duration || 0)}
        onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime || 0)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setCurrentTime(duration);
        }}
      />
      <button type="button" onClick={toggle}>{playing ? 'Ⅱ 暂停本站讲解' : '▶ 播放本站讲解'}</button>
      <div className="audio-progress"><span style={{ width: `${progress}%` }} /></div>
      <div className="audio-meta">
        <small>统一音源：{fileName}</small>
        <small>{formatTime(currentTime)} / {formatTime(duration)}</small>
      </div>
      {autoplayBlocked && <small className="audio-hint">浏览器拦截了有声自动播放，点播放即可继续。</small>}
      <div className="subtitle-card">
        <span>讲解字幕</span>
        <b>{lines[activeLine] ? `${lines[activeLine]}。` : stop.hook}</b>
      </div>
      <div className="narration-lines caption-lines">
        {lines.map((line: string, idx: number) => <span key={line} className={idx === activeLine && playing ? 'active' : ''}>{line}。</span>)}
      </div>
    </div>
  );
}

function ClipThumb({ clip }: { clip: string }) {
  const meta = d.assets.clips[clip] || d.assets.clips.clip_2;
  return (
    <div className="clip-thumb">
      <ClipPoster clip={clip} />
      <span>{meta.duration}</span>
      <b>{meta.label}</b>
    </div>
  );
}

function Scr4B({ ctx }: { ctx: any }) {
  const mapping = d.batchAutoassign.byScript[ctx.scriptId];
  const albumInputRef = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<any[]>([]);
  const [assigning, setAssigning] = useState(false);
  const materialFiles = ctx.materialFiles || [];
  const clipOrder = clipOrderForScript(ctx.scriptId, ctx.editmatch);
  const uploadAssignments = uploadAssignmentsFor(ctx.scriptId, ctx.editmatch, materialFiles);
  const covered = new Set([...items.map((item) => item.actNo), ...uploadAssignments.map((item) => item.actNo)]);
  const missing = [1, 2, 3, 4].filter((idx) => !covered.has(idx));
  const sortedMapping = clipOrder
    .map((clip) => mapping.find((item: any) => item.clip === clip))
    .filter(Boolean);

  function addBatchFiles(files: FileList | null) {
    if (!files?.length) return;
    const nextFiles = Array.from(files).slice(0, 4).map((file) => ({
      id: `${file.name}-${file.size}-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      name: file.name,
      size: file.size,
      type: file.type || 'video/*',
      url: URL.createObjectURL(file),
      isVideo: (file.type || '').startsWith('video/'),
    }));
    materialFiles.forEach((file: any) => file.url && URL.revokeObjectURL(file.url));
    ctx.setMaterialFiles(nextFiles);
    ctx.setMaterialClips([]);
    ctx.showToast(`已按预制顺序匹配 ${nextFiles.length} 段视频`);
  }

  function selectClip(item: any) {
    if (items.some((picked) => picked.clip === item.clip)) {
      setItems(items.filter((picked) => picked.clip !== item.clip));
      return;
    }
    setAssigning(true);
    window.setTimeout(() => {
      setItems([...items, item]);
      setAssigning(false);
    }, 450);
  }

  function changeAct(clip: string, actNo: number) {
    setItems(items.map((item) => item.clip === clip ? { ...item, actNo, actName: `第 ${actNo} 幕` } : item));
  }

  function oneClick() {
    if (items.length) {
      ctx.setMaterialClips(uniqueList(items.map((item) => item.clip)));
      ctx.setMaterialFiles([]);
    }
    if (missing.length) ctx.showToast(`已用占位补齐缺失片段：${missing.join('/')}`);
    ctx.setScreen('scr6');
  }

  return (
    <div className="screen">
      <Header title="批量上传 · 一键成片" onBack={() => ctx.setScreen('scr4')} />
      <input ref={albumInputRef} className="hidden-file" type="file" accept="video/*,image/*" multiple onChange={(event) => addBatchFiles(event.target.files)} />
      <div className="notice">一次选多段，AI 自动分配到 4 个空间片段。</div>
      <button className="large-upload" type="button" onClick={() => albumInputRef.current?.click()}>
        <b>＋ 选择 N 段视频 / 从相册多选</b>
        <span>{assigning ? 'AI 分配中...' : `已选 ${materialFiles.length || items.length} 段`}</span>
      </button>
      <div className="batch-pool">
        {sortedMapping.map((item: any) => (
          <button
            key={item.clip}
            type="button"
            className={cls(items.some((picked) => picked.clip === item.clip) && 'selected')}
            onClick={() => selectClip(item)}
          >
            <ClipPoster clip={item.clip} />
            <span>{item.clip}</span>
          </button>
        ))}
      </div>
      <SectionTitle title="已选素材列表" />
      <div className="batch-list">
        {uploadAssignments.map((item: any) => (
          <div key={item.file.id} className="batch-row">
            <ClipMedia act={{ act: item.actNo, clip: item.clip, sourceMedia: item.file }} className="batch-row-media" />
            <div>
              <b>{item.file.name}</b>
              <span>按预制表匹配：第 {item.actNo} 幕·{item.actName} · {item.clip}</span>
            </div>
            <TagChip tone="green">已匹配</TagChip>
          </div>
        ))}
        {items.map((item) => (
          <div key={item.clip} className="batch-row">
            <ClipPoster clip={item.clip} />
            <div>
              <b>{d.assets.clips[item.clip]?.label || item.clip}</b>
              <span>AI 建议：第 {item.actNo} 幕·{item.actName} · {item.conf}%</span>
            </div>
            <select value={item.actNo} onChange={(event) => changeAct(item.clip, Number(event.target.value))}>
              {[1, 2, 3, 4].map((idx) => <option key={idx} value={idx}>第 {idx} 幕</option>)}
            </select>
          </div>
        ))}
      </div>
      <div className="coverage">
        <div className="between">
          <b>覆盖度 {covered.size}/4</b>
          <span>{missing.length ? `缺第 ${missing.join('/')} 幕` : '完整覆盖'}</span>
        </div>
        <div className="audio-progress"><span style={{ width: `${covered.size * 25}%` }} /></div>
      </div>
      <PrimaryButton onClick={oneClick}>一键成片</PrimaryButton>
      <PrimaryButton variant="secondary" onClick={() => ctx.setScreen('scr5')}>查看识别详情</PrimaryButton>
      <PrimaryButton variant="ghost" onClick={() => ctx.setScreen('scr4')}>回到逐站上传</PrimaryButton>
    </div>
  );
}

function Scr5({ ctx }: { ctx: any }) {
  const matches = getSharedRecognitionMatches(ctx.scriptId, ctx.materialClips || [], ctx.materialFiles || [], ctx.stationIdx);
  const rec = matches[0];
  const allTags = uniqueList(matches.flatMap((item: any) => item.resultTags || []));
  const avgConfidence = Math.round(matches.reduce((sum: number, item: any) => sum + (item.confidence || 0), 0) / matches.length);
  const roleRec = ctx.roleRecommendationForTags(allTags);
  const category = d.roleRecommend.categories.find((item: any) => item.id === ctx.roleDraft.category);
  const rolePool = ctx.roleByCategory(ctx.roleDraft.category);
  const currentFiles = ctx.materialFiles || [];
  const sampleClips = ctx.materialClips || [];
  const materialCount = currentFiles.length + sampleClips.length;
  const matchedNames = matches.map((item: any) => item.sceneName).join(' / ');
  const suggestions = rec.suggest || d.guides.host.coCreate.map((item: any) => ({ ...item, label: item.title, cta: '去补充' }));

  function changeCategory(nextCategory: string) {
    const nextRole = ctx.roleByCategory(nextCategory)[0];
    ctx.setRoleDraft({ ...ctx.roleDraft, category: nextCategory, roleId: nextRole?.id || ctx.roleDraft.roleId });
  }

  return (
    <div className="screen recognition-screen">
      <Header title="AI 识别结果" subtitle="共享素材库" onBack={() => ctx.setScreen('scr4')} />

      <section className="recognition-hero-card">
        <div className="recognition-person">
          <RoleAvatar roleId={ctx.roleDraft.roleId || ctx.roleId} size={54} badge="done" />
          <div>
            <h2>{ctx.displayRoleName} · 多素材识别完成</h2>
            <p>已匹配空间片段：{matchedNames}</p>
          </div>
        </div>
        <div className="recognition-score">
          <strong>{avgConfidence}%</strong>
          <span>识别度</span>
        </div>
      </section>

      <section className="recognition-section material-review-card">
        <div className="recognition-section-head">
          <div>
            <h2>参与识别的素材</h2>
            <p>来自第 1-4 站共用素材库，共 {materialCount || matches.length} 段</p>
          </div>
          <TagChip tone="green">已读取</TagChip>
        </div>
        <div className="recognition-material-grid">
          {currentFiles.map((file: any) => (
            <div className="recognition-material" key={file.id}>
              {file.isVideo ? <video src={file.url} muted playsInline controls /> : <img src={file.url} alt={file.name} />}
              <b>{file.name}</b>
              <span>{Math.max(1, Math.round(file.size / 1024 / 1024))} MB</span>
            </div>
          ))}
          {sampleClips.map((clip: string) => (
            <div className="recognition-material" key={clip}>
              <ClipPoster clip={clip} />
              <b>{d.assets.clips[clip]?.label || rec.sceneName}</b>
              <span>{d.assets.clips[clip]?.duration || '示例素材'}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="recognition-section recognition-result-card">
        <div className="recognition-section-head">
          <div>
            <h2>AI 看到了什么</h2>
            <p>
              {matches.length > 1
                ? `AI 已从共享素材库匹配到 ${matches.length} 个空间片段，可共同生成剧本结构。`
                : rec.verdict}
            </p>
          </div>
          <TagChip tone="green">可入片</TagChip>
        </div>
        <div className="chip-row">{allTags.map((tag: string) => <TagChip key={tag} tone="green">{tag}</TagChip>)}</div>
        <div className="recognition-facts">
          <div>
            <span>匹配片段</span>
            <b>{matches.length}/4</b>
          </div>
          <div>
            <span>推荐结构</span>
            <b>多幕合成</b>
          </div>
          <div>
            <span>下一步</span>
            <b>身份确认</b>
          </div>
        </div>
      </section>

      <SectionTitle title="共同推荐的剧本片段" sub="根据共享素材库自动匹配，可作为成片的多幕结构" />
      <div className="shared-match-list">
        {matches.map((match: any) => (
          <div className="act-card recognition-act-card shared-match-card" key={`${match.idx}-${match.sourceClip}`}>
            <TagChip tone="red">第{match.act.no}幕 · {match.act.name}</TagChip>
            <h3>{match.act.narration}</h3>
            <p>{match.act.knowledge}</p>
            <small>素材来源：{match.sourceKind === 'sample' ? (d.assets.clips[match.sourceClip]?.label || match.sourceClip) : match.sourceClip}</small>
            <div className="storyboard-row">
              {match.storyboard.map((item: string, idx: number) => <span key={item}>{idx + 1}. {item}</span>)}
            </div>
          </div>
        ))}
      </div>

      <div className="role-recommend recognition-role-card">
        <SectionTitle title="成片身份确认" />
        <div className="recommend-role-card">
          <RoleAvatar roleId={roleRec.role} size={48} ring="white" />
          <div>
            <b>AI 推荐：{ctx.roles[roleRec.role]?.name}（{d.roleRecommend.categories.find((item: any) => item.id === roleRec.category)?.label}）</b>
            <span>{roleRec.reason}</span>
          </div>
        </div>
        <label>
          角色品类
          <select value={ctx.roleDraft.category} onChange={(event) => changeCategory(event.target.value)}>
            {d.roleRecommend.categories.map((item: any) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
        <label>
          具体角色
          <select value={ctx.roleDraft.roleId} onChange={(event) => ctx.setRoleDraft({ ...ctx.roleDraft, roleId: event.target.value })}>
            {rolePool.map((role: any) => <option key={role.id} value={role.id}>{role.name}</option>)}
          </select>
        </label>
        <label>
          自己起一个角色名
          <input value={ctx.roleDraft.customName} onChange={(event) => ctx.setRoleDraft({ ...ctx.roleDraft, customName: event.target.value })} placeholder="例如：留园过客" />
        </label>
        <small>当前口吻：{category?.label} · 手动输入优先用于成片署名。</small>
      </div>

      <SectionTitle title="AI 建议补齐" />
      <div className="suggest-list">
        {suggestions.map((item: any) => (
          <button key={item.id} type="button" onClick={() => ctx.showToast(`${item.label} 已记录`)}>
            <span>{item.label}</span>
            {item.tag && <TagChip tone="red">{item.tag}</TagChip>}
            <b>{item.cta} ›</b>
          </button>
        ))}
      </div>
      <PrimaryButton onClick={() => ctx.setScreen('scr6')}>确认生成单人成片</PrimaryButton>
      <PrimaryButton variant="secondary" onClick={() => {
        ctx.setStationIdx(Math.min(4, ctx.stationIdx + 1));
        ctx.setScreen('scr4');
      }}>继续补素材</PrimaryButton>
    </div>
  );
}

function Scr6({ ctx }: { ctx: any }) {
  const acts = actsForPlayer(ctx.editmatch, ctx.editOverride, ctx.materialFiles || [], ctx.scriptId);
  const publish = getPublishPackage(ctx.scriptId, ctx.editmatch, ctx.displayRoleName);

  async function copyPackage() {
    const text = `${publish.title}\n${publish.topics.join(' ')}\n📍${publish.location}`;
    try {
      await navigator.clipboard.writeText(text);
      ctx.showToast('发布包已复制');
    } catch {
      ctx.showToast('复制受限，已在页面展示发布文案');
    }
  }

  return (
    <div className="screen finished-screen">
      <Header title="我的成片" onBack={() => ctx.setScreen('scr5')} />
      <FilmPlayer acts={acts} roleId={ctx.roleDraft.roleId || ctx.roleId} roleName={ctx.displayRoleName} label={ctx.editmatch.label} scriptId={ctx.scriptId} />
      <PrimaryButton variant="secondary" onClick={() => ctx.setScreen('scr6b')}>微调这条片子 ›</PrimaryButton>
      <div className="publish-card">
        <div className="publish-head">
          <img src={assetPath(d.assets.misc['icon_douyin.svg'])} alt="抖音" />
          <b>抖音发布包</b>
        </div>
        <div className="publish-body">
          <ScriptCover file={publish.cover} />
          <div>
            <h3>{publish.title}</h3>
            <p>{publish.topics.join(' ')}</p>
            <span>位置：{publish.location}</span>
            <small>封面：{publish.coverLabel}</small>
          </div>
        </div>
      </div>
      <PrimaryButton onClick={copyPackage}>一键复制·去抖音发布</PrimaryButton>
      <button className="group-link" type="button" onClick={() => ctx.setScreen('scr7')}>看群像片 5/5 凑齐解锁 ›</button>
    </div>
  );
}

function cleanFilmTitle(label: string) {
  return label.replace(/^短片名：/, '').replace(/^单人成片 · /, '');
}

function getPublishPackage(scriptId: ScriptId, editmatch: any, roleName: string) {
  const title = cleanFilmTitle(editmatch.label);
  if (scriptId === 'shiyuzhe') {
    return {
      title,
      topics: ['#SpacePlay', '#空间剧场', '#留园', '#石语者', '#观窗者', '#园林知识'],
      location: '留园',
      cover: 'cover_shiyuzhe.jpg',
      coverLabel: `${title} · 听窗一幕`,
    };
  }
  return {
    title,
    topics: ['#SpacePlay', '#空间剧场', '#留园', `#${roleName}`, '#框景'],
    location: '留园',
    cover: 'cover_solo_xu_louchuang.jpg',
    coverLabel: `${title} · 漏窗一幕`,
  };
}

function resolveAudio(input: string, scriptId: ScriptId, actNo: number) {
  const aliases = d.audioLibrary.aliases;
  const library = d.audioLibrary.library;
  if (input?.endsWith('.mp3')) return input;
  if (aliases[input]) return library[aliases[input]];
  const filmKey = d.audioLibrary.filmBgm[scriptId]?.[String(actNo)];
  return library[filmKey] || input;
}

function cleanNarrationText(text: string) {
  return String(text || '').replace(/[「」《》]/g, '').replace(/[—–]+/g, '，').trim();
}

function narrationRate(scriptId: ScriptId) {
  return scriptId === 'shiyuzhe' ? 1.7 : 1.7;
}

function qwenNarrationPlaybackRate(scriptId: ScriptId) {
  return scriptId === 'shiyuzhe' ? 1.7 : 1.7;
}

function narrationVolume(scriptId: ScriptId) {
  return scriptId === 'shiyuzhe' ? 0.7 : 0.7;
}

function filmBgmBaseVolume(scriptId: ScriptId) {
  return scriptId === 'shiyuzhe' ? 0.2 : 0.2;
}

function filmBgmHighlightRatio(scriptId: ScriptId, actNo: number) {
  const ratios: Record<ScriptId, number[]> = {
    liuyuanju: [0.34, 0.46, 0.4, 0.52],
    shiyuzhe: [0.36, 0.42, 0.48, 0.54],
  };
  return ratios[scriptId]?.[Math.max(0, actNo - 1)] ?? 0.42;
}

function seekBgmHighlightStart(music: HTMLAudioElement, scriptId: ScriptId, actNo: number) {
  const applyStart = () => {
    if (!Number.isFinite(music.duration) || music.duration <= 12) return;
    const ratio = filmBgmHighlightRatio(scriptId, actNo);
    const tail = Math.min(14, Math.max(8, music.duration * 0.2));
    const maxStart = Math.max(0, music.duration - tail);
    music.currentTime = Math.min(maxStart, Math.max(0, music.duration * ratio));
  };
  return new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    const applyAndFinish = () => {
      applyStart();
      finish();
    };
    if (music.readyState >= 1) {
      applyAndFinish();
      return;
    }
    music.addEventListener('loadedmetadata', applyAndFinish, { once: true });
    window.setTimeout(finish, 650);
  });
}

function narrationDurationMs(text: string, scriptId: ScriptId, fallbackSec?: number) {
  const cleaned = cleanNarrationText(text);
  const hanCount = (cleaned.match(/[\u4e00-\u9fa5]/g) || []).length;
  const otherCount = cleaned.replace(/[\u4e00-\u9fa5\s，。！？；：、,.!?;:]/g, '').length;
  const estimated = ((hanCount * 190 + otherCount * 110) / narrationRate(scriptId)) + 1800;
  return Math.max(6000, Number(fallbackSec || 0) * 1000, estimated);
}

function pickNarrationVoice(scriptId: ScriptId) {
  if (!('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  const chineseVoices = voices.filter((voice) => /zh|cmn|yue/i.test(voice.lang) || /Chinese|中文|普通话|Mandarin/i.test(voice.name));
  const pool = chineseVoices.length ? chineseVoices : voices;
  const naturalPattern = /Doubao|豆包|火山|Volcano|ByteDance|Natural|Neural|Online|Premium|Microsoft|晓|云|Hui|Yao|Xiao|Yun|Kangkang|Yaoyao|Huihui/i;
  const natural = pool.filter((voice) => naturalPattern.test(voice.name));
  const genderPattern = scriptId === 'shiyuzhe'
    ? /Yunxi|Yunjian|Yunyang|Kangkang|Kang|Male|男|云希|云健|云扬|子墨|青叔/i
    : /Xiaoxiao|Xiaoyi|Huihui|Yaoyao|Ting|Female|女|晓晓|晓伊|慧慧|瑶瑶|湾湾|灿灿/i;
  const scoreVoice = (voice: SpeechSynthesisVoice) => {
    const name = voice.name;
    return (genderPattern.test(name) ? 20 : 0)
      + (/Doubao|豆包|火山|Volcano|ByteDance/i.test(name) ? 18 : 0)
      + (/Natural|Neural|Online|Premium/i.test(name) ? 14 : 0)
      + (/Microsoft/i.test(name) ? 8 : 0)
      + (/zh-CN|cmn-Hans/i.test(voice.lang) ? 5 : 0);
  };
  return [...pool].sort((a, b) => scoreVoice(b) - scoreVoice(a))[0]
    || natural[0]
    || pool[0]
    || null;
}

function speakCaption(text: string, scriptId: ScriptId) {
  if (!('speechSynthesis' in window)) return false;
  const speech = window.speechSynthesis;
  speech.cancel();
  const utterance = new SpeechSynthesisUtterance(cleanNarrationText(text));
  utterance.lang = 'zh-CN';
  utterance.rate = narrationRate(scriptId);
  utterance.pitch = scriptId === 'shiyuzhe' ? 0.94 : 1.02;
  utterance.volume = narrationVolume(scriptId);
  const voice = pickNarrationVoice(scriptId);
  if (voice) utterance.voice = voice;
  speech.speak(utterance);
  return true;
}

function playBrowserNarration(text: string, scriptId: ScriptId) {
  return Promise.resolve(speakCaption(text, scriptId));
}

function actsForPlayer(editmatch: any, override: any, materialFiles: any[] = [], scriptId: ScriptId = editmatch.scriptId) {
  const mediaByClip = uploadMediaByClip(scriptId, editmatch, materialFiles);
  if (!override?.tracks) {
    return editmatch.acts.map((act: any) => ({
      ...act,
      sourceMedia: mediaByClip[act.clip],
    }));
  }
  return override.tracks.video.map((video: any, index: number) => {
    const base = editmatch.acts.find((act: any) => act.act === video.act) || editmatch.acts[index] || {};
    const music = override.tracks.music.find((item: any) => item.act === video.act) || {};
    const voice = override.tracks.voice.find((item: any) => item.act === video.act) || {};
    const fx = override.tracks.fx.find((item: any) => item.act === video.act) || {};
    return {
      ...base,
      act: video.act,
      clip: video.clip,
      caption: voice.caption || base.caption,
      bgm: music.bgm || base.bgm,
      fx: fx.on === false ? null : fx.fx || base.fx,
      durationSec: video.dur,
      volume: music.volume,
      muted: music.muted,
      sourceMedia: mediaByClip[video.clip],
    };
  });
}

function FilmPlayer({ acts, roleId, roleName, label, scriptId }: { acts: any[]; roleId: string; roleName: string; label: string; scriptId: ScriptId }) {
  const [index, setIndex] = useState(0);
  const [soundBlocked, setSoundBlocked] = useState(false);
  const [narrationOn, setNarrationOn] = useState(true);
  const [voiceReadyTick, setVoiceReadyTick] = useState(0);
  const bgmRef = useRef<HTMLAudioElement | null>(null);
  const voiceRef = useRef<HTMLAudioElement | null>(null);
  const soundRunRef = useRef(0);
  const act = acts[index] || acts[0];
  const audioName = resolveAudio(act.bgm, scriptId, index + 1);

  function stopSound() {
    soundRunRef.current += 1;
    if (bgmRef.current) {
      stopManagedAudio(bgmRef.current);
      bgmRef.current = null;
    }
    if (voiceRef.current) {
      stopManagedAudio(voiceRef.current);
      voiceRef.current = null;
    }
    window.speechSynthesis?.cancel();
  }

  function startNarration(runId: number) {
    if (!narrationOn) return Promise.resolve(false);
    const actNo = Number(act.act || index + 1);
    const voice = trackManagedAudio(new Audio(qwenTtsAssetPath(scriptId, actNo)));
    voice.volume = narrationVolume(scriptId);
    voice.playbackRate = qwenNarrationPlaybackRate(scriptId);
    voiceRef.current = voice;
    return voice.play()
      .then(() => true)
      .catch((error) => {
        if (voiceRef.current === voice) voiceRef.current = null;
        stopManagedAudio(voice);
        if (soundRunRef.current !== runId) return false;
        if (error?.name === 'NotAllowedError' || error?.name === 'AbortError') return false;
        return playBrowserNarration(act.caption, scriptId);
      });
  }

  function startSound() {
    stopSound();
    const runId = soundRunRef.current + 1;
    soundRunRef.current = runId;
    const actNo = Number(act.act || index + 1);
    const voicePromise = startNarration(runId);

    if (act.muted) {
      voicePromise.then((spoke) => {
        if (soundRunRef.current === runId) setSoundBlocked(narrationOn && !spoke);
      });
      return;
    }
    try {
      const music = trackManagedAudio(new Audio(bgmAssetPath(audioName)));
      music.loop = true;
      music.preload = 'auto';
      const baseVolume = filmBgmBaseVolume(scriptId);
      music.volume = Math.min(1, Math.max(0, baseVolume * Number(act.volume ?? 1)));
      bgmRef.current = music;
      setSoundBlocked(false);
      const musicPromise = seekBgmHighlightStart(music, scriptId, actNo)
        .then(() => {
          if (soundRunRef.current !== runId || bgmRef.current !== music) return false;
          return music.play().then(() => true);
        })
        .catch(() => false)
        .then((started) => {
          if (!started) {
            if (bgmRef.current === music) bgmRef.current = null;
            stopManagedAudio(music);
          }
          return started;
        });
      Promise.all([voicePromise, musicPromise]).then(([spoke, musicStarted]) => {
        if (soundRunRef.current === runId) setSoundBlocked(!musicStarted || (narrationOn && !spoke));
      });
    } catch {
      voicePromise.then((spoke) => {
        if (soundRunRef.current === runId) setSoundBlocked(narrationOn && !spoke);
      });
    }
  }

  useEffect(() => {
    setIndex(0);
  }, [acts.length, label]);

  useEffect(() => {
    if (!('speechSynthesis' in window)) return;
    const speech = window.speechSynthesis;
    const previousHandler = speech.onvoiceschanged;
    speech.getVoices();
    speech.onvoiceschanged = (event) => {
      previousHandler?.call(speech, event);
      setVoiceReadyTick((value) => value + 1);
    };
    return () => {
      if (speech.onvoiceschanged !== previousHandler) {
        speech.onvoiceschanged = previousHandler;
      }
    };
  }, []);

  useEffect(() => {
    const currentDuration = narrationDurationMs(act.caption, scriptId, act.durationSec);
    const timer = window.setInterval(() => setIndex((value) => (value + 1) % acts.length), currentDuration);
    return () => window.clearInterval(timer);
  }, [acts.length, act.caption, act.durationSec, index, scriptId]);

  useEffect(() => {
    startSound();
    return () => {
      stopSound();
    };
  }, [index, act.caption, act.muted, audioName, scriptId, act.volume, voiceReadyTick, narrationOn]);

  function playSound() {
    startSound();
  }

  return (
    <div className={cls('film-player cinematic-player', scriptId === 'shiyuzhe' && 'artisan-film')} onClick={soundBlocked ? playSound : undefined}>
      <ClipMedia act={act} className="film-bg" />
      <div className="film-vignette" />
      <div className="film-top">
        <div className="film-role">
          <RoleAvatar roleId={roleId} size={36} ring="white" />
          <div><b>{roleName}</b><span>单人成片</span></div>
        </div>
        <div className="film-controls">
          <div className="film-progress-group">
            <div className="segment-bars">
              {acts.map((_: any, idx: number) => <span key={idx} className={idx <= index ? 'on' : ''} />)}
            </div>
            <b>{index + 1}/{acts.length}</b>
          </div>
          <button
            className={cls('voice-toggle', !narrationOn && 'off')}
            type="button"
            aria-pressed={narrationOn}
            onClick={(event) => {
              event.stopPropagation();
              setNarrationOn((value) => !value);
            }}
          >
            口播{narrationOn ? '开' : '关'}
          </button>
        </div>
      </div>
      <div className="film-caption">
        <p>{act.caption}</p>
      </div>
    </div>
  );
}

function createEditable(editmatch: any) {
  let start = 0;
  const video = editmatch.acts.map((act: any) => {
    const item = { act: act.act, clip: act.clip, start, dur: 7 };
    start += 7;
    return item;
  });
  return {
    clipOrder: editmatch.clipOrder,
    totalSec: start,
    tracks: {
      video,
      music: editmatch.acts.map((act: any, idx: number) => ({ act: act.act, bgm: act.bgm, start: idx * 7, volume: 0.8, muted: false })),
      voice: editmatch.acts.map((act: any, idx: number) => ({ act: act.act, caption: act.caption, captionStart: idx * 7 + 0.5 })),
      fx: editmatch.acts.map((act: any) => ({ act: act.act, fx: act.fx, on: true })),
    },
    musicLibrary: Object.values(d.audioLibrary.library),
    fxLibrary: editmatch.acts.map((act: any) => act.fx),
  };
}

function recalcEditable(editable: any) {
  let cursor = 0;
  const video = editable.tracks.video.map((item: any) => {
    const next = { ...item, start: cursor };
    cursor += Number(item.dur);
    return next;
  });
  const starts = Object.fromEntries(video.map((item: any) => [item.act, item.start]));
  return {
    ...editable,
    totalSec: cursor,
    clipOrder: video.map((item: any) => item.clip),
    tracks: {
      ...editable.tracks,
      video,
      music: editable.tracks.music.map((item: any) => ({ ...item, start: starts[item.act] ?? item.start })),
      voice: editable.tracks.voice.map((item: any) => ({ ...item, captionStart: (starts[item.act] ?? 0) + 0.5 })),
    },
  };
}

function Scr6B({ ctx }: { ctx: any }) {
  const [editable, setEditable] = useState(() => ctx.editOverride || createEditable(ctx.editmatch));
  const [selectedAct, setSelectedAct] = useState(editable.tracks.video[0]?.act || 1);
  const selectedVideo = editable.tracks.video.find((item: any) => item.act === selectedAct);
  const selectedMusic = editable.tracks.music.find((item: any) => item.act === selectedAct);
  const selectedVoice = editable.tracks.voice.find((item: any) => item.act === selectedAct);
  const selectedFx = editable.tracks.fx.find((item: any) => item.act === selectedAct);

  function updateTrack(track: string, patch: any) {
    setEditable((current: any) => recalcEditable({
      ...current,
      tracks: {
        ...current.tracks,
        [track]: current.tracks[track].map((item: any) => item.act === selectedAct ? { ...item, ...patch } : item),
      },
    }));
  }

  function moveAct(from: number, to: number) {
    const rows = [...editable.tracks.video];
    const [picked] = rows.splice(from, 1);
    rows.splice(to, 0, picked);
    setEditable(recalcEditable({ ...editable, tracks: { ...editable.tracks, video: rows } }));
  }

  function deleteAct() {
    if (editable.tracks.video.length <= 1) return;
    setEditable(recalcEditable({
      ...editable,
      tracks: Object.fromEntries(Object.entries(editable.tracks).map(([key, rows]: any) => [key, rows.filter((item: any) => item.act !== selectedAct)])),
    }));
    setSelectedAct(editable.tracks.video.find((item: any) => item.act !== selectedAct)?.act || 1);
  }

  function reset() {
    const fresh = createEditable(ctx.editmatch);
    setEditable(fresh);
    setSelectedAct(fresh.tracks.video[0].act);
  }

  return (
    <div className="screen editor-screen">
      <Header
        title="微调 · 单人成片"
        onBack={() => ctx.setScreen('scr6')}
        action={<button className="text-link" type="button" onClick={reset}>重置</button>}
      />
      <div className="editor-preview">
        <ClipPoster clip={selectedVideo?.clip || 'clip_2'} />
        <div>
          <TagChip tone="gold">预览</TagChip>
          <p>{selectedVoice?.caption}</p>
        </div>
      </div>
      <div className="timeline-editor">
        <div className="time-scale">0────5────10────15────20────25 ▮</div>
        <TrackRow title="视频轨" rows={editable.tracks.video} total={editable.totalSec} selectedAct={selectedAct} setSelectedAct={setSelectedAct} onMove={moveAct} label={(row: any) => row.clip} />
        <TrackRow title="音乐轨" rows={editable.tracks.music} total={editable.totalSec} selectedAct={selectedAct} setSelectedAct={setSelectedAct} onMove={moveAct} label={(row: any) => row.muted ? '静音' : resolveAudio(row.bgm, ctx.scriptId, row.act)} />
        <TrackRow title="字幕轨" rows={editable.tracks.voice} total={editable.totalSec} selectedAct={selectedAct} setSelectedAct={setSelectedAct} onMove={moveAct} label={(row: any) => row.caption.slice(0, 8)} />
        <TrackRow title="特效层" rows={editable.tracks.fx} total={editable.totalSec} selectedAct={selectedAct} setSelectedAct={setSelectedAct} onMove={moveAct} label={(row: any) => row.on ? row.fx : '关闭'} />
      </div>
      <div className="property-panel">
        <h3>选中片段属性</h3>
        <label>开始时间<input value={`${selectedVideo?.start ?? 0}s`} readOnly /></label>
        <label>时长<input type="number" min={4} max={12} value={selectedVideo?.dur || 7} onChange={(event) => updateTrack('video', { dur: Number(event.target.value) })} /></label>
        <label>音乐
          <select value={selectedMusic?.bgm} onChange={(event) => updateTrack('music', { bgm: event.target.value })}>
            {Object.values(d.audioLibrary.library).map((name: any) => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>
        <label>音量<input type="range" min="0" max="1" step="0.05" value={selectedMusic?.volume ?? 0.8} onChange={(event) => updateTrack('music', { volume: Number(event.target.value) })} /></label>
        <label className="check-line"><input type="checkbox" checked={!!selectedMusic?.muted} onChange={(event) => updateTrack('music', { muted: event.target.checked })} /> 静音本幕</label>
        <label>字幕<textarea value={selectedVoice?.caption || ''} onChange={(event) => updateTrack('voice', { caption: event.target.value })} /></label>
        <label>字幕出现<input type="range" min="0" max={editable.totalSec} step="0.5" value={selectedVoice?.captionStart || 0} onChange={(event) => updateTrack('voice', { captionStart: Number(event.target.value) })} /></label>
        <label className="check-line"><input type="checkbox" checked={selectedFx?.on !== false} onChange={(event) => updateTrack('fx', { on: event.target.checked })} /> 开启特效</label>
        <div className="editor-actions">
          <PrimaryButton variant="secondary" onClick={deleteAct}>删除片段</PrimaryButton>
          <PrimaryButton onClick={() => {
            ctx.setEditOverride(recalcEditable(editable));
            ctx.showToast('多轨修改已保存');
            ctx.setScreen('scr6');
          }}>保存并预览</PrimaryButton>
        </div>
      </div>
    </div>
  );
}

function TrackRow({ title, rows, total, selectedAct, setSelectedAct, onMove, label }: any) {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  return (
    <div className="track-row">
      <b>{title}</b>
      <div className="track-lane">
        {rows.map((row: any, idx: number) => (
          <button
            key={`${title}-${row.act}`}
            type="button"
            draggable
            onDragStart={() => setDragIndex(idx)}
            onDragOver={(event) => event.preventDefault()}
            onDrop={() => {
              if (dragIndex !== null) onMove(dragIndex, idx);
              setDragIndex(null);
            }}
            onClick={() => setSelectedAct(row.act)}
            className={cls('track-block', row.act === selectedAct && 'selected')}
            style={{ left: `${((row.start || 0) / total) * 100}%`, width: `${(((row.dur || 7) / total) * 100)}%` }}
          >
            {label(row)}
          </button>
        ))}
      </div>
    </div>
  );
}

function Scr7({ ctx }: { ctx: any }) {
  const ensemble = d.ensembleLiuyuanju;
  const [progress, setProgress] = useState(ensemble.progressMock.from);
  const [play, setPlay] = useState(false);
  const roles = ctx.roles;

  useEffect(() => {
    const timer = window.setInterval(() => setProgress((value: number) => Math.min(100, value + 2)), 900);
    return () => window.clearInterval(timer);
  }, []);

  const acts = ensemble.acts.map((act: any) => ({
    act: act.act,
    clip: act.clip,
    actName: `${act.theme} · ${roles[act.role]?.name}`,
    caption: `${act.caption}（${act.knowledge}）`,
    bgm: 'music_sizhu_finale.mp3',
    fx: 'fx_juzhu_04.webm',
  }));

  return (
    <div className="screen">
      <Header title="本场次状态" onBack={() => ctx.setScreen('scr6')} />
      {play ? (
        <FilmPlayer acts={acts} roleId="role_teller" roleName="说书人" label="群像揭秘片" scriptId="liuyuanju" />
      ) : (
        <>
          <div className="celebrate-card">
            <h1>5 / 5 全员到齐！</h1>
            <p>AI 正在合成《留园局·终局》文化揭秘片</p>
            <div className="avatar-row ensemble">
              {ensemble.acts.map((act: any) => <RoleAvatar key={act.role} roleId={act.role} size={58} badge="done" ring="gold" />)}
            </div>
            <div className="audio-progress"><span style={{ width: `${progress}%` }} /></div>
            <b>{progress}% · AI 合成中，预计还需约 30 秒</b>
          </div>
          <div className="stepper">
            {ensemble.steps.map((step: string, idx: number) => <span key={step} className={idx === ensemble.steps.length - 1 ? 'active' : 'done'}>{step}</span>)}
          </div>
          <SectionTitle title="群像剧本大纲" />
          <div className="outline-list">
            {ensemble.acts.map((act: any) => (
              <div key={act.act}>
                <RoleAvatar roleId={act.role} size={38} />
                <div>
                  <b>第{act.act}幕·{act.theme} — {roles[act.role]?.name}</b>
                  <p>{act.caption}（{act.knowledge}）</p>
                </div>
              </div>
            ))}
          </div>
          <SectionTitle title="已完成的关键素材" />
          <div className="thumb-grid compact">
            {ensemble.keyClips.map((clip: string) => <ClipThumb key={clip} clip={clip} />)}
          </div>
          <PrimaryButton onClick={() => setPlay(true)} disabled={progress < 100}>播放群像 60 秒揭秘片</PrimaryButton>
          <p className="footnote">约 30 秒后，5 人的素材将合剪成 60 秒的揭秘片。</p>
        </>
      )}
    </div>
  );
}

export default App;
