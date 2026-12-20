import { useEffect, useState } from 'react';
import {
  Alert, Box, Button, Chip, CircularProgress, Divider, MenuItem, Paper, Stack, Table, TableBody, TableCell,
  TableContainer, TableRow, TextField, Typography,
} from '@mui/material';
import { Download, PlayArrow, Refresh, WifiOff } from '@mui/icons-material';
import { aimClient } from '../../services/aim/client';
import { useAuthStore } from '../../stores/auth';
import { useRuntimeStore } from '../../stores/runtime';

interface RecordItem { name: string; passed: number; failed: number; at: string; detail?: string; durationMs?: number }

export function DevToolsPage() {
  const user = useAuthStore((s) => s.user);
  const { connection, lastHeartbeatAt, lastError } = useRuntimeStore();
  const [target, setTarget] = useState('u2');
  const [mode, setMode] = useState<'peer' | 'group'>('peer');
  const [count, setCount] = useState(3);
  const [interval, setIntervalMs] = useState(500);
  const [textBase, setTextBase] = useState('devtools-test');
  const [running, setRunning] = useState(false);
  const [records, setRecords] = useState<RecordItem[]>([]);
  const [error, setError] = useState('');
  const [health, setHealth] = useState('');
  const [media, setMedia] = useState('');
  const [diag, setDiag] = useState(() => aimClient.getEventDiagnostics());

  useEffect(() => {
    const tick = () => setDiag(aimClient.getEventDiagnostics());
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const addRecord = (r: RecordItem) => setRecords((prev) => [r, ...prev]);
  const testHealth = async () => {
    setHealth('检查中...');
    const started = performance.now();
    const url = `${aimClient.brokerURL}/api/health`;
    try {
      const res = await fetch(url, { headers: { Accept: 'application/json' } });
      // 先按文本读：代理未启动 / 404 / 网关错误时响应体可能是空的或 HTML，
      // 直接 res.json() 会抛 “Unexpected end of JSON input”，掩盖真实原因。
      const raw = await res.text();
      let json: { errCode?: number; errMsg?: string; data?: { ok?: boolean; api?: string } } | undefined;
      if (raw) { try { json = JSON.parse(raw); } catch { json = undefined; } }
      const ok = Boolean(res.ok && json?.data?.ok);
      const reason = ok
        ? ''
        : `HTTP ${res.status}${json?.errMsg ? ` · ${json.errMsg}` : ''}${raw ? ` · ${raw.slice(0, 120)}` : ' · 空响应，通常是 broker 未启动或 /broker 未配置代理'}`;
      setHealth(ok ? `Broker 正常 · API ${json?.data?.api}` : `异常：${reason}`);
      addRecord({
        name: 'Broker/API 健康检查', passed: ok ? 1 : 0, failed: ok ? 0 : 1,
        at: new Date().toISOString(), durationMs: Math.round(performance.now() - started),
        detail: `${url}\nHTTP ${res.status}${json ? `\n${JSON.stringify(json)}` : `\n${raw.slice(0, 400) || '(空响应)'}`}`,
      });
    } catch (e) {
      const message = e instanceof Error ? e.message : '失败';
      setHealth(`异常：${message}`);
      addRecord({ name: 'Broker/API 健康检查', passed: 0, failed: 1, at: new Date().toISOString(), durationMs: Math.round(performance.now() - started), detail: `${url}\n${message}` });
    }
  };
  const runMessageTest = async () => {
    if (!user) return; setRunning(true); setError('');
    const started = performance.now(); let passed = 0; let failed = 0; const details: string[] = [];
    for (let i = 0; i < count; i += 1) {
      try {
        const r = await aimClient.sendMessage({ recvID: mode === 'peer' ? target : undefined, groupID: mode === 'group' ? target : undefined, text: `${textBase}-${Date.now()}-${i}` });
        passed += 1; details.push(`${i + 1}: OK serverMsgID=${r.serverMsgID}`);
      } catch (e) { failed += 1; details.push(`${i + 1}: FAIL ${e instanceof Error ? e.message : 'unknown'}`); }
      if (i < count - 1) await new Promise((r) => setTimeout(r, interval));
    }
    addRecord({ name: `发送测试 ${mode === 'peer' ? '单聊' : '群聊'} → ${target}`, passed, failed, at: new Date().toISOString(), detail: details.join('\n'), durationMs: Math.round(performance.now() - started) });
    setRunning(false);
  };
  const reconnect = async () => {
    try { await aimClient.disconnect(); await new Promise((r) => setTimeout(r, 800)); await aimClient.connect(); addRecord({ name: '手动断开并重连', passed: 1, failed: 0, at: new Date().toISOString() }); }
    catch (e) { setError(e instanceof Error ? e.message : '重连失败'); addRecord({ name: '手动断开并重连', passed: 0, failed: 1, at: new Date().toISOString(), detail: String(e) }); }
  };
  const uploadMedia = async (file: File) => {
    try { const result = await aimClient.uploadFile(file); setMedia(`${result.name} · ${result.size} bytes · SHA256 ${result.sha256}`); addRecord({ name: '媒体上传', passed: 1, failed: 0, at: new Date().toISOString(), detail: result.url }); }
    catch (e) { setError(e instanceof Error ? e.message : '上传失败'); addRecord({ name: '媒体上传', passed: 0, failed: 1, at: new Date().toISOString(), detail: String(e) }); }
  };
  const exportJSON = () => download(`aim-devtools-${Date.now()}.json`, JSON.stringify(records, null, 2), 'application/json');
  const exportMarkdown = () => download(`aim-devtools-${Date.now()}.md`, `# AIM Web 测试报告\n\n- 时间: ${new Date().toISOString()}\n- 用户: ${user?.userID}\n- 环境: ${aimClient.apiURL || 'same-origin'} / ${aimClient.gatewayURL} / ${aimClient.brokerURL}\n\n| 测试 | 成功 | 失败 | 耗时 | 时间 |\n|---|---|---|---|---|\n${records.map((r) => `| ${r.name} | ${r.passed} | ${r.failed} | ${r.durationMs ?? '-'} | ${r.at} |`).join('\n')}\n\n## 明细\n${records.map((r) => `### ${r.name}\n\n\`\`\`\n${r.detail || ''}\n\`\`\``).join('\n\n')}`, 'text/markdown');

  return (
    <Box sx={{ maxWidth: 1100, mx: 'auto', p: { xs: 2, md: 3 } }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 2 }}><Typography variant="h5" style={{ fontWeight: 700 }} sx={{ flexGrow: 1 }}>AIM 测试控制台</Typography><Chip label="开发 / 测试环境" color="warning" size="small" /></Stack>
      {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError('')}>{error}</Alert>}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '1fr 1fr' }, gap: 2 }}>
        <Paper elevation={0} sx={{ p: 2.5, border: '1px solid', borderColor: 'divider' }}>
          <Typography style={{ fontWeight: 650 }} sx={{ mb: 1.5 }}>连接诊断</Typography>
          <TableContainer><Table size="small"><TableBody>
            <Row k="API 地址" v={aimClient.apiURL || '同源 /api'} /><Row k="Gateway" v={aimClient.gatewayURL} /><Row k="Token Broker" v={aimClient.brokerURL} /><Row k="当前用户" v={user?.userID || '-'} />
            <Row k="连接状态" v={connection} /><Row k="最近心跳" v={lastHeartbeatAt ? new Date(lastHeartbeatAt).toLocaleTimeString() : '等待中'} />
            <Row k="重连次数" v={String(aimClient.reconnectCount)} /><Row k="最后错误" v={lastError || '无'} /><Row k="客户端版本" v="aim-web 0.1.0 (Go SDK wasm)" />
          </TableBody></Table></TableContainer>
          {health && <Alert severity={health.startsWith('Broker 正常') ? 'success' : 'warning'} sx={{ mt: 1.5 }}>{health}</Alert>}
          <Stack direction="row" spacing={1} sx={{ mt: 2, flexWrap: 'wrap' }}><Button startIcon={<Refresh />} onClick={testHealth}>API 健康检查</Button><Button startIcon={<WifiOff />} onClick={reconnect}>断开并重连</Button></Stack>
        </Paper>
        <Paper elevation={0} sx={{ p: 2.5, border: '1px solid', borderColor: 'divider' }}>
          <Typography style={{ fontWeight: 650 }} sx={{ mb: 1.5 }}>消息测试</Typography>
          <Stack spacing={1.5}>
            <Stack direction="row" spacing={1}><TextField select size="small" label="类型" value={mode} onChange={(e) => setMode(e.target.value as 'peer' | 'group')} sx={{ width: 120 }}><MenuItem value="peer">单聊</MenuItem><MenuItem value="group">群聊</MenuItem></TextField><TextField size="small" label={mode === 'peer' ? '接收用户 ID' : '群组 ID'} value={target} onChange={(e) => setTarget(e.target.value)} fullWidth /></Stack>
            <Stack direction="row" spacing={1}><TextField size="small" type="number" label="条数" value={count} onChange={(e) => setCount(Math.max(1, Math.min(50, Number(e.target.value))))} sx={{ width: 110 }} /><TextField size="small" type="number" label="间隔 ms" value={interval} onChange={(e) => setIntervalMs(Math.max(0, Number(e.target.value)))} sx={{ width: 130 }} /><TextField size="small" label="内容前缀" value={textBase} onChange={(e) => setTextBase(e.target.value)} fullWidth /></Stack>
            <Button variant="contained" startIcon={running ? <CircularProgress size={16} color="inherit" /> : <PlayArrow />} disabled={running || !target} onClick={runMessageTest}>执行受控发送测试</Button>
            <Typography variant="caption" color="text.secondary">测试消息带 devtools-test 标识，最多 50 条；不会自动对生产环境执行。</Typography>
          </Stack>
        </Paper>
        <Paper elevation={0} sx={{ p: 2.5, border: '1px solid', borderColor: 'divider' }}>
          <Typography style={{ fontWeight: 650 }} sx={{ mb: 1.5 }}>媒体测试</Typography>
          <Button component="label" variant="outlined">选择文件上传<input hidden type="file" onChange={(e) => e.target.files?.[0] && uploadMedia(e.target.files[0])} /></Button>
          {media && <Alert severity="success" sx={{ mt: 1.5, wordBreak: 'break-all' }}>{media}</Alert>}
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>上传到 AIM 当前 MinIO 链路，并计算 SHA256。</Typography>
        </Paper>
        <Paper elevation={0} sx={{ p: 2.5, border: '1px solid', borderColor: 'divider' }}>
          <Typography style={{ fontWeight: 650 }} sx={{ mb: 1.5 }}>多账号 / 离线测试</Typography>
          <Typography variant="body2" color="text.secondary">多账号与离线补拉由 Playwright 在独立浏览器上下文执行，不在同一页面切换账号伪造。运行：</Typography><Box component="pre" sx={{ bgcolor: 'action.hover', p: 1.5, borderRadius: 1, mt: 1, fontSize: 12, overflow: 'auto' }}>npx playwright test tests/e2e</Box>
        </Paper>
        <Paper elevation={0} sx={{ p: 2.5, border: '1px solid', borderColor: 'divider', gridColumn: { lg: '1 / -1' } }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 1.5, flexWrap: 'wrap', gap: 1 }}>
            <Typography style={{ fontWeight: 650, flexGrow: 1 }}>事件总线 / 回调分发诊断</Typography>
            <Chip size="small" label={`内核事件 ${diag.sdk.stats.emitted ?? 0}`} />
            <Chip size="small" label={`已分发 ${diag.sdk.stats.delivered ?? 0}`} color="success" variant="outlined" />
            <Chip size="small" label={`监听异常 ${(diag.sdk.stats.failed ?? 0) + diag.listenerErrors}`} color={((diag.sdk.stats.failed ?? 0) + diag.listenerErrors) > 0 ? 'error' : 'default'} variant="outlined" />
            <Chip size="small" label={`精确监听 ${diag.sdk.stats.exactListeners ?? 0} / 通配 ${(diag.sdk.stats.anyListeners ?? 0) + diag.wildcardListeners}`} variant="outlined" />
          </Stack>
          <Stack direction="row" spacing={0.75} sx={{ mb: 1.5, flexWrap: 'wrap', gap: 0.75 }}>
            {Object.entries(diag.counts).length === 0 ? <Typography variant="caption" color="text.secondary">暂无业务事件</Typography>
              : Object.entries(diag.counts).sort((a, b) => b[1] - a[1]).map(([name, count]) => <Chip key={name} size="small" label={`${name} × ${count}`} variant="outlined" />)}
          </Stack>
          <Divider sx={{ mb: 1 }} />
          <Box sx={{ maxHeight: 260, overflow: 'auto' }}>
            {diag.recent.length === 0 ? <Typography variant="body2" color="text.secondary">暂无内核事件；登录并触发收发消息/撤回/会话更新后可在此观察事件流。</Typography>
              : diag.recent.slice(-30).reverse().map((item, index) => (
                <Box key={`${item.at}-${index}`} sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, py: 0.5, borderBottom: '1px dashed', borderColor: 'divider' }}>
                  <Typography variant="caption" color="text.secondary" sx={{ width: 76, flexShrink: 0 }}>{new Date(item.at).toLocaleTimeString()} </Typography>
                  <Typography variant="caption" style={{ fontWeight: 600, width: 220, flexShrink: 0, wordBreak: 'break-all' }}>{item.event}</Typography>
                  <Typography variant="caption" color={item.errCode ? 'error' : 'text.secondary'} sx={{ wordBreak: 'break-all' }}>
                    {item.errCode ? `err ${item.errCode} · ${item.errMsg}` : summarizeEventData(item.data)}
                  </Typography>
                </Box>
              ))}
          </Box>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>事件由 SDK 统一分发器按「精确 → 前缀 → 通配」顺序投递；单个监听器异常不会阻断其它回调，计数每秒刷新。</Typography>
        </Paper>
      </Box>
      <Paper elevation={0} sx={{ p: 2.5, mt: 2, border: '1px solid', borderColor: 'divider' }}>
        <Stack direction="row" spacing={1} sx={{ mb: 1.5 }}><Typography style={{ fontWeight: 650 }} sx={{ flexGrow: 1 }}>测试记录</Typography><Button size="small" startIcon={<Download />} onClick={exportJSON} disabled={!records.length}>导出 JSON</Button><Button size="small" startIcon={<Download />} onClick={exportMarkdown} disabled={!records.length}>导出 Markdown</Button></Stack>
        <Divider sx={{ mb: 1 }} />
        {records.length === 0 ? <Typography color="text.secondary" variant="body2">暂无测试记录</Typography> : records.map((r, i) => <Box key={`${r.at}-${i}`} sx={{ py: 1 }}><Stack direction="row" spacing={1}><Typography variant="body2" style={{ fontWeight: 600 }} sx={{ flexGrow: 1 }}>{r.name}</Typography><Chip size="small" color={r.failed ? 'error' : 'success'} label={`成功 ${r.passed} / 失败 ${r.failed}`} /></Stack>{r.detail && <Typography variant="caption" component="pre" color="text.secondary" sx={{ whiteSpace: 'pre-wrap', mt: 0.5 }}>{r.detail}</Typography>}</Box>)}
      </Paper>
    </Box>
  );
}
function Row({ k, v }: { k: string; v: string }) { return <TableRow><TableCell sx={{ color: 'text.secondary', width: 120 }}>{k}</TableCell><TableCell sx={{ wordBreak: 'break-all' }}>{v}</TableCell></TableRow>; }
function summarizeEventData(data: unknown): string {
  if (data === undefined || data === null || data === '') return '—';
  const text = typeof data === 'string' ? data : (() => { try { return JSON.stringify(data); } catch { return String(data); } })();
  return text.length > 160 ? `${text.slice(0, 160)}…` : text;
}
function download(name: string, content: string, type: string) { const blob = new Blob([content], { type }); const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
