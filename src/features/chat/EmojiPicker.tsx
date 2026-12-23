import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { Box, Button, Dialog, IconButton, InputBase, Paper, Tab, Tabs, Tooltip, Typography } from '@mui/material';
import { Search, Close } from '@mui/icons-material';

interface EmojiCategory { id: string; label: string; icon: string; emojis: string[] }

const EMOJI_CATEGORIES: EmojiCategory[] = [
  { id: 'smileys', label: '笑脸与人物', icon: '😀', emojis: ['😀','😃','😄','😁','😆','😅','🤣','😂','🙂','😉','😊','😇','🥰','😍','🤩','😘','😗','😙','😋','😛','😜','🤪','😝','🤑','🤗','🤭','🤫','🤔','🤐','🤨','😐','😑','😶','😏','😒','🙄','😬','🤥','😌','😔','😪','🤤','😴','😷','🤒','🤕','🤢','🤮','🥵','🥶','🥴','😵','🤯','🤠','🥳','🥸','😎','🤓','🧐','😕','😟','🙁','😮','😯','😲','😳','🥺','😦','😧','😨','😰','😥','😢','😭','😱','😖','😣','😞','😓','😩','😫','🥱','😤','😡','😠','🤬','😈','👿','💀','🤡','👻','👽','🤖'] },
  { id: 'gestures', label: '手势与身体', icon: '👍', emojis: ['👍','👎','👌','🤌','🤏','✌️','🤞','🤟','🤘','🤙','👈','👉','👆','🖕','👇','☝️','👋','🤚','🖐️','🖖','👏','🙌','🤲','🙏','🤝','💪','🦾','🦿','🦵','🦶','👂','🦻','👃','🧠','🫀','🫁','🦷','🦴','👀','👁️','👅','👄','💋','🩸'] },
  { id: 'animals', label: '动物与自然', icon: '🐶', emojis: ['🐶','🐱','🐭','🐹','🐰','🦊','🐻','🐼','🐨','🐯','🦁','🐮','🐷','🐸','🐵','🐔','🐧','🐦','🐤','🦆','🦅','🦉','🦇','🐺','🐗','🐴','🦄','🐝','🐛','🦋','🐌','🐞','🐜','🪲','🦗','🕷️','🦂','🐢','🐍','🦎','🦖','🦕','🐙','🦑','🦐','🦞','🦀','🐡','🐠','🐟','🐬','🐳','🐋','🦈','🐊','🐅','🐆','🦓','🦍','🦧','🐘','🦛','🦏','🐪','🐫','🦒','🦘','🐃','🐂','🐄','🐎','🐖','🐏','🐑','🦙','🐐','🦌','🐕','🐩','🦮','🐈','🐓','🦃','🦚','🦜','🦢','🦩','🕊️','🐇','🦝','🦨','🦡','🦦','🦥','🐁','🐀','🐿️','🦔','🌵','🎄','🌲','🌳','🌴','🌱','🌿','☘️','🍀','🎍','🎋','🍃','🍂','🍁','🍄','🌾','💐','🌷','🌹','🌺','🌸','🌼','🌻','🌞','🌝','🌛','🌜','🌚','🌕','🌖','🌗','🌘','🌑','🌒','🌓','🌔','🌙','🌎','🌍','🌏','🪐','💫','⭐','🌟','✨','⚡','☄️','💥','🔥','🌪️','🌈','☀️','🌤️','⛅','🌥️','☁️','🌦️','🌧️','⛈️','🌩️','🌨️','❄️','☃️','⛄','🌬️','💨','💧','💦','☔','☂️','🌊'] },
  { id: 'food', label: '食物与饮料', icon: '🍔', emojis: ['🍏','🍎','🍐','🍊','🍋','🍌','🍉','🍇','🍓','🫐','🍈','🍒','🍑','🥭','🍍','🥥','🥝','🍅','🍆','🥑','🥦','🥬','🥒','🌶️','🫑','🌽','🥕','🫒','🧄','🧅','🥔','🍠','🥐','🥯','🍞','🥖','🥨','🧀','🥚','🍳','🧈','🥞','🧇','🥓','🥩','🍗','🍖','🦴','🌭','🍔','🍟','🍕','🫓','🥪','🥙','🧆','🌮','🌯','🫔','🥗','🥘','🫕','🥫','🍝','🍜','🍲','🍛','🍣','🍱','🥟','🦪','🍤','🍙','🍚','🍘','🍥','🥠','🥮','🍢','🍡','🍧','🍨','🍦','🥧','🧁','🍰','🎂','🍮','🍭','🍬','🍫','🍿','🍩','🍪','🌰','🥜','🍯','🥛','🍼','🫖','☕','🍵','🧃','🥤','🧋','🍶','🍺','🍻','🥂','🍷','🥃','🍸','🍹','🧉','🍾','🧊','🥄','🍴','🍽️'] },
  { id: 'activity', label: '活动与运动', icon: '⚽', emojis: ['⚽','🏀','🏈','⚾','🥎','🎾','🏐','🏉','🥏','🎱','🪀','🏓','🏸','🏒','🏑','🥍','🏏','🥅','⛳','🏹','🎣','🤿','🥊','🥋','🎽','🛹','🛼','🛷','⛸️','🥌','🎿','⛷️','🏂','🏋️','🤼','🤸','⛹️','🤺','🤾','🏌️','🏇','🧘','🏄','🏊','🤽','🚣','🧗','🚵','🚴','🏆','🥇','🥈','🥉','🏅','🎖️','🏵️','🎗️','🎫','🎟️','🎪','🤹','🎭','🎨','🎬','🎤','🎧','🎼','🎹','🥁','🎷','🎺','🎸','🪕','🎻','🎲','♟️','🎯','🎳','🎮','🎰','🧩'] },
  { id: 'travel', label: '旅行与地点', icon: '✈️', emojis: ['🚗','🚕','🚙','🚌','🚎','🏎️','🚓','🚑','🚒','🚐','🛻','🚚','🚛','🚜','🦯','🦽','🦼','🛴','🚲','🛵','🏍️','🛺','🚨','🚔','🚍','🚘','🚖','🚡','🚠','🚟','🚃','🚋','🚞','🚝','🚄','🚅','🚈','🚂','🚆','🚇','🚊','🚉','✈️','🛫','🛬','🛩️','💺','🛰️','🚀','🛸','🚁','🛶','⛵','🚤','🛥️','🛳️','⛴️','🚢','⚓','⛽','🚧','🚦','🚥','🚏','🗺️','🗿','🗽','🗼','🏰','🏯','🏟️','🎡','🎢','🎠','⛲','⛱️','🏖️','🏝️','🏜️','🌋','⛰️','🏔️','🗻','🏕️','⛺','🏠','🏡','🏘️','🏚️','🏗️','🏭','🏢','🏬','🏣','🏤','🏥','🏦','🏨','🏪','🏫','🏩','💒','🏛️','⛪','🕌','🕍','🛕','🕋','⛩️','🌁','🌃','🏙️','🌄','🌅','🌆','🌇','🌉','♨️','🎆','🎇','🎑','🧱','🪨','🪵','🛖','🛕'] },
  { id: 'objects', label: '物品', icon: '💡', emojis: ['⌚','📱','💻','⌨️','🖥️','🖨️','🖱️','🖲️','🕹️','🗜️','💽','💾','💿','📀','📼','📷','📸','📹','🎥','📽️','🎞️','📞','☎️','📟','📠','📺','📻','🎙️','🎚️','🎛️','🧭','⏱️','⏲️','⏰','🕰️','⌛','⏳','📡','🔋','🔌','💡','🔦','🕯️','🪔','🧯','🛢️','💸','💵','💴','💶','💷','🪙','💰','💳','💎','⚖️','🪜','🧰','🪛','🔧','🔨','⚒️','🛠️','⛏️','🪚','🔩','⚙️','🪤','🧱','⛓️','🧲','🔫','💣','🧨','🪓','🔪','🗡️','⚔️','🛡️','🚬','⚰️','🪦','⚱️','🏺','🔮','📿','🧿','💈','⚗️','🧪','🧫','🧬','🔭','🔬','🕳️','🩹','🩺','💊','💉','🩸','🧹','🪠','🧺','🧻','🚽','🚰','🚿','🛁','🪥','🧼','🪒','🧽','🪣','🧴','🛎️','🔑','🗝️','🚪','🪑','🛋️','🛏️','🛌','🧸','🪆','🖼️','🪞','🪟','🛍️','🛒','🎁','🎈','🎏','🎀','🪄','🪅','🎊','🎉','🎎','🏮','🎐','🧧','✉️','📩','📨','📧','💌','📥','📤','📦','🏷️','🪧','📪','📫','📬','📭','📮','📝','✏️','✒️','🖋️','🖊️','🖌️','🖍️','📒','📓','📔','📕','📗','📘','📙','📚','📖','🔖','🧷','🔗','📎','🖇️','📐','📏','🧮','📌','📍','✂️','🖊️','🗃️','🗄️','🗑️','🔒','🔓','🔏','🔐','🔑','🗝️'] },
  { id: 'symbols', label: '符号', icon: '❤️', emojis: ['❤️','🧡','💛','💚','💙','💜','🖤','🤍','🤎','💔','❣️','💕','💞','💓','💗','💖','💘','💝','💟','☮️','✝️','☪️','🕉️','☸️','✡️','🔯','🕎','☯️','☦️','🛐','⛎','♈','♉','♊','♋','♌','♍','♎','♏','♐','♑','♒','♓','🆔','⚛️','🉑','☢️','☣️','📴','📳','🈶','🈚','🈸','🈺','🈷️','✴️','🆚','💮','🉐','㊙️','㊗️','🈴','🈵','🈹','🈲','🅰️','🅱️','🆎','🆑','🅾️','🆘','❌','⭕','🛑','⛔','📛','🚫','💯','💢','♨️','🚷','🚯','🚳','🚱','🔞','📵','🚭','❗','❕','❓','❔','‼️','⁉️','🔅','🔆','〽️','⚠️','🚸','🔱','⚜️','🔰','♻️','✅','🈯','💹','❇️','✳️','❎','🌐','💠','Ⓜ️','🌀','💤','🏧','🚾','♿','🅿️','🛗','🈳','🈂️','🛂','🛃','🛄','🛅','🚹','🚺','🚼','🚻','🚮','🎦','📶','🈁','🔣','ℹ️','🔤','🔡','🔠','🆖','🆗','🆙','🆒','🆕','🆓','0️⃣','1️⃣','2️⃣','3️⃣','4️⃣','5️⃣','6️⃣','7️⃣','8️⃣','9️⃣','🔟','🔢','#️⃣','*️⃣','⏏️','▶️','⏸️','⏯️','⏹️','⏺️','⏭️','⏮️','⏩','⏪','⏫','⏬','◀️','🔼','🔽','➡️','⬅️','⬆️','⬇️','↗️','↘️','↙️','↖️','↕️','↔️','↪️','↩️','⤴️','⤵️','🔀','🔁','🔂','🔄','🔃','🎵','🎶','➕','➖','➗','✖️','🟰','♾️','💲','💱','™️','©️','®️','👁️‍🗨️','🔚','🔙','🔛','🔝','🔜','〰️','➰','➿','✔️','☑️','🔘','🔴','🟠','🟡','🟢','🔵','🟣','⚫','⚪','🟤','🔺','🔻','🔸','🔹','🔶','🔷','🔳','🔲','▪️','▫️','◾','◽','◼️','◻️','🟥','🟧','🟨','🟩','🟦','🟪','⬛','⬜','🟫','🔈','🔇','🔉','🔊','🔔','🔕','📣','📢'] },
  { id: 'flags', label: '旗帜', icon: '🏁', emojis: ['🏁','🚩','🎌','🏴','🏳️','🏳️‍🌈','🏳️‍⚧️','🏴‍☠️','🇨🇳','🇭🇰','🇲🇴','🇹🇼','🇯🇵','🇰🇷','🇸🇬','🇲🇾','🇹🇭','🇻🇳','🇮🇳','🇮🇩','🇵🇭','🇺🇸','🇨🇦','🇬🇧','🇫🇷','🇩🇪','🇮🇹','🇪🇸','🇵🇹','🇳🇱','🇧🇪','🇨🇭','🇦🇹','🇸🇪','🇳🇴','🇩🇰','🇫🇮','🇮🇸','🇵🇱','🇨🇿','🇬🇷','🇹🇷','🇷🇺','🇺🇦','🇧🇷','🇲🇽','🇦🇷','🇨🇱','🇿🇦','🇪🇬','🇸🇦','🇦🇪','🇮🇱','🇮🇷','🇦🇺','🇳🇿'] },
];

const STICKERS = ['smile', 'heart', 'thumbs', 'party', 'fire', 'coffee'];
const RECENT_KEY = 'aim.emoji.recent';
const FAVORITE_KEY = 'aim.emoji.favorites';

export function EmojiPicker({ open, onEmoji, onSticker, onClose }: {
  open: boolean;
  onEmoji: (emoji: string) => void;
  onSticker?: (url: string, stickerID: string) => void;
  onClose?: () => void;
}) {
  const [tab, setTab] = useState(0);
  const [keyword, setKeyword] = useState('');
  const [recent, setRecent] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]') as string[]; } catch { return []; }
  });
  const [favorites, setFavorites] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem(FAVORITE_KEY) || '[]') as string[]; } catch { return []; }
  });
  const panelRef = useRef<HTMLDivElement>(null);
  // 长按预览：与 Android/iOS 一致，长按贴纸先放大预览，点「发送」才真正发出
  const [preview, setPreview] = useState<{ url: string; id: string } | null>(null);
  const pressTimerRef = useRef<number | null>(null);
  const pressFiredRef = useRef(false);

  const clearPress = () => {
    if (pressTimerRef.current !== null) {
      window.clearTimeout(pressTimerRef.current);
      pressTimerRef.current = null;
    }
  };
  useEffect(() => clearPress, []);

  const startPress = (event: ReactPointerEvent<HTMLElement>, url: string, id: string) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    pressFiredRef.current = false;
    clearPress();
    pressTimerRef.current = window.setTimeout(() => {
      pressTimerRef.current = null;
      pressFiredRef.current = true;
      setPreview({ url, id });
    }, 420);
  };

  const endPress = () => {
    clearPress();
    const fired = pressFiredRef.current;
    pressFiredRef.current = false;
    return fired;
  };

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose?.(); } };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target || panelRef.current?.contains(target)) return;
      // 触发按钮自己会切换 open 状态，交给按钮 click 处理，避免开关互相抵消
      if (target.closest('[data-emoji-toggle="true"]')) return;
      onClose?.();
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [open, onClose]);

  const categories = useMemo(() => {
    const built: Array<{ id: string; label: string; icon: string; emojis: string[] }> = [];
    if (recent.length) built.push({ id: 'recent', label: '最近使用', icon: '🕘', emojis: recent });
    built.push(...EMOJI_CATEGORIES);
    built.push({ id: 'favorites', label: '收藏（在表情上右键收藏/取消）', icon: '⭐', emojis: favorites });
    built.push({ id: 'stickers', label: '贴纸', icon: '🖼️', emojis: [] });
    return built;
  }, [recent, favorites]);

  const current = categories[Math.min(tab, categories.length - 1)];

  const pick = (emoji: string) => {
    onEmoji(emoji);
    const next = [emoji, ...recent.filter((e) => e !== emoji)].slice(0, 36);
    setRecent(next);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  };

  const toggleFavorite = (emoji: string) => {
    const next = favorites.includes(emoji) ? favorites.filter((e) => e !== emoji) : [emoji, ...favorites].slice(0, 48);
    setFavorites(next);
    try { localStorage.setItem(FAVORITE_KEY, JSON.stringify(next)); } catch { /* 存储满时忽略 */ }
  };

  const searchResults = keyword.trim() ? Array.from(new Set(EMOJI_CATEGORIES.flatMap((c) => c.emojis))).filter((e) => keyword.includes(e)) : [];
  const keywords = keyword.trim().toLowerCase();
  // 中文搜索别名
  const alias: Record<string, string[]> = {
    '笑': ['😀','😄','😁','😆','😅','😂','🤣','🙂','😊','😇'],
    '哭': ['😢','😭','🥺','😿'],
    '心': ['❤️','🧡','💛','💚','💙','💜','🖤','💔','💕','💖'],
    '赞': ['👍','👏','🙌','💯'],
    '火': ['🔥','❤️‍🔥'],
    'ok': ['👌','🆗','✅'],
    '笑死': ['😂','🤣'],
    '谢谢': ['🙏','🤝'],
    '握手': ['🤝'],
    '庆祝': ['🎉','🥳','🎊'],
    '好的': ['👌','✅'],
  };
  const aliasHits = Object.entries(alias).filter(([k]) => keywords.includes(k)).flatMap(([, v]) => v);
  const allSearch = Array.from(new Set([...searchResults, ...aliasHits]));

  const onGridKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const keys = ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'];
    if (!keys.includes(e.key)) return;
    const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button'));
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (current < 0 || buttons.length === 0) return;
    const columns = 8;
    const delta = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowDown' ? columns : -columns;
    const next = Math.min(buttons.length - 1, Math.max(0, current + delta));
    e.preventDefault();
    buttons[next]?.focus();
  };

  if (!open) return null;
  return (
    <Paper elevation={6} ref={panelRef} data-testid="emoji-picker" sx={{ position: 'absolute', bottom: '100%', left: 0, mb: 1, width: { xs: 'calc(100vw - 32px)', sm: 360 }, maxWidth: 380, height: 'min(360px, calc(100dvh - 190px))', display: 'flex', flexDirection: 'column', overflow: 'hidden', borderRadius: 2.5, border: '1px solid', borderColor: 'divider', zIndex: 20 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, px: 1, py: 0.75, borderBottom: '1px solid', borderColor: 'divider' }}>
        <InputBase autoFocus value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="搜索表情（支持拼音/中文别名）" sx={{ flexGrow: 1, fontSize: 13, px: 1 }} startAdornment={<Search sx={{ fontSize: 18, color: 'text.secondary', mr: 0.5 }} />} />
        <IconButton size="small" onClick={onClose}><Close fontSize="small" /></IconButton>
      </Box>
      <Tabs value={Math.min(tab, categories.length - 1)} onChange={(_, v) => setTab(v)} variant="scrollable" scrollButtons="auto" sx={{ minHeight: 36, px: 0.5, borderBottom: '1px solid', borderColor: 'divider', '& .MuiTab-root': { minWidth: 36, minHeight: 36, p: 0, fontSize: 18 } }}>
        {categories.map((c) => <Tooltip key={c.id} title={c.label}><Tab value={categories.indexOf(c)} label={c.icon} /></Tooltip>)}
      </Tabs>
      <Box sx={{ flexGrow: 1, overflowY: 'auto', p: 1 }}>
        {keyword.trim() ? (
          allSearch.length ? (
            <Box onKeyDown={onGridKeyDown} sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(34px, 1fr))', gap: 0.25 }}>
              {allSearch.map((e, i) => <EmojiButton key={`${e}-${i}`} emoji={e} favorite={favorites.includes(e)} onToggleFavorite={toggleFavorite} onClick={() => pick(e)} />)}
            </Box>
          ) : <Typography variant="caption" color="text.secondary" sx={{ display: 'block', py: 4, textAlign: 'center' }}>没有匹配的表情</Typography>
        ) : current?.id === 'stickers' ? (
          <Box>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>内置贴纸（前端静态资源，当前服务端未提供自定义贴纸上传）· 长按可预览</Typography>
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 1 }}>
              {STICKERS.map((id) => {
                const url = `${window.location.origin}${import.meta.env.BASE_URL || '/'}stickers/${id}.svg`;
                return (
                  <Box
                    key={id}
                    component="button"
                    type="button"
                    onPointerDown={(e: ReactPointerEvent<HTMLElement>) => startPress(e, url, id)}
                    onPointerUp={() => { if (endPress()) return; }}
                    onPointerLeave={clearPress}
                    onPointerCancel={clearPress}
                    onContextMenu={(e: ReactMouseEvent) => { e.preventDefault(); setPreview({ url, id }); }}
                    onClick={() => { if (pressFiredRef.current) { pressFiredRef.current = false; return; } onSticker?.(url, id); }}
                    sx={{ border: 0, p: 0.5, borderRadius: 2, cursor: 'pointer', bgcolor: 'action.hover', '&:hover': { bgcolor: 'action.selected' } }}
                  >
                    <Box component="img" src={url} alt={id} sx={{ width: '100%', aspectRatio: '1', display: 'block' }} />
                  </Box>
                );
              })}
            </Box>
          </Box>
        ) : (
          <>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.75 }}>
              {current?.label} · 方向键移动 · 右键收藏
            </Typography>
            {current?.id === 'favorites' && (current?.emojis.length ?? 0) === 0 ? (
              <Typography variant="body2" color="text.secondary" sx={{ py: 4, textAlign: 'center' }}>还没有收藏表情，在任意表情上右键即可收藏</Typography>
            ) : (
              <Box onKeyDown={onGridKeyDown} sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(34px, 1fr))', gap: 0.25 }}>
                {(current?.emojis ?? []).map((e, i) => <EmojiButton key={`${e}-${i}`} emoji={e} favorite={favorites.includes(e)} onToggleFavorite={toggleFavorite} onClick={() => pick(e)} />)}
              </Box>
            )}
          </>
        )}
      </Box>
      <Dialog open={Boolean(preview)} onClose={() => setPreview(null)} maxWidth="xs">
        <Box sx={{ p: 2, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1.5, minWidth: 240 }}>
          {preview && <Box component="img" src={preview.url} alt={preview.id} sx={{ width: 200, height: 200, objectFit: 'contain' }} />}
          <Box sx={{ display: 'flex', gap: 1 }}>
            <Button variant="contained" onClick={() => { if (preview) onSticker?.(preview.url, preview.id); setPreview(null); }}>发送</Button>
            <Button onClick={() => setPreview(null)}>关闭</Button>
          </Box>
        </Box>
      </Dialog>
    </Paper>
  );
}

function EmojiButton({ emoji, onClick, favorite, onToggleFavorite }: { emoji: string; onClick: () => void; favorite?: boolean; onToggleFavorite?: (emoji: string) => void }) {
  return (
    <Box component="button" type="button" onClick={onClick} aria-label={emoji} title={`${emoji}${favorite ? '（已收藏，右键取消）' : '（右键收藏）'}`}
      onContextMenu={(e: ReactMouseEvent) => { e.preventDefault(); onToggleFavorite?.(emoji); }}
      sx={{ position: 'relative', border: 0, background: 'transparent', cursor: 'pointer', fontSize: 22, lineHeight: 1, width: 34, height: 34, borderRadius: 1.5, display: 'grid', placeItems: 'center', '&:hover': { bgcolor: 'action.hover' }, '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main' } }}>
      {emoji}
      {favorite && <span aria-hidden style={{ position: 'absolute', right: 1, top: 0, fontSize: 9, lineHeight: 1 }}>★</span>}
    </Box>
  );
}

