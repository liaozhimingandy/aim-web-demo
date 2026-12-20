import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Box, Button, CircularProgress, Dialog, IconButton, Stack, Tooltip, Typography } from '@mui/material';
import {
  ArrowRightAlt, BrushOutlined, CircleOutlined, ClearAll, Close, ContentCopyOutlined,
  CropSquare, DownloadOutlined, Replay, Send, TextFields, Undo, ContentCut,
} from '@mui/icons-material';
import {
  Canvas, Ellipse, FabricImage, IText, Path, PencilBrush, Rect as FabricRect, type FabricObject,
} from 'fabric';

interface Props {
  /** 当前页面的静态截图（由 modern-screenshot 生成）；null 表示关闭 */
  sourceCanvas: HTMLCanvasElement | null;
  onClose: () => void;
  onCapture: (file: File) => void;
  /** 复制/保存成功后通知宿主关闭截图层并给出提示 */
  onDone?: (message: string) => void;
}

interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface Selection {
  x: number;
  y: number;
  w: number;
  h: number;
}

type Tool = 'rect' | 'ellipse' | 'arrow' | 'brush' | 'text';
type Step = 'select' | 'annotate';

const TOOLS: Array<{ key: Tool; label: string; icon: React.ReactNode; testId: string }> = [
  { key: 'rect', label: '矩形', icon: <CropSquare fontSize="small" />, testId: 'screenshot-tool-rect' },
  { key: 'ellipse', label: '椭圆圈选', icon: <CircleOutlined fontSize="small" />, testId: 'screenshot-tool-ellipse' },
  { key: 'arrow', label: '箭头', icon: <ArrowRightAlt fontSize="small" />, testId: 'screenshot-tool-arrow' },
  { key: 'brush', label: '画笔', icon: <BrushOutlined fontSize="small" />, testId: 'screenshot-tool-brush' },
  { key: 'text', label: '文字', icon: <TextFields fontSize="small" />, testId: 'screenshot-tool-text' },
];

const COLORS = [
  { value: '#fa5151', label: '微信红' },
  { value: '#ff9f0a', label: '橙色' },
  { value: '#34c759', label: '绿色' },
  { value: '#0a84ff', label: '蓝色' },
  { value: '#ffffff', label: '白色' },
];

const STROKE_WIDTHS = [
  { value: 3, label: '细' },
  { value: 5, label: '中' },
  { value: 8, label: '粗' },
];

function contentRect(surface: HTMLElement | null, naturalWidth: number, naturalHeight: number): Rect {
  if (!surface) return { left: 0, top: 0, width: 0, height: 0 };
  const box = surface.getBoundingClientRect();
  if (!naturalWidth || !naturalHeight) return { left: 0, top: 0, width: box.width, height: box.height };
  const scale = Math.min(box.width / naturalWidth, box.height / naturalHeight);
  const width = naturalWidth * scale;
  const height = naturalHeight * scale;
  return { left: (box.width - width) / 2, top: (box.height - height) / 2, width, height };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

function toFile(blob: Blob): File {
  const now = new Date();
  const pad = (v: number) => String(v).padStart(2, '0');
  const name = `screenshot-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}.png`;
  return new File([blob], name, { type: 'image/png' });
}

function arrowPathData(x1: number, y1: number, x2: number, y2: number, strokeWidth: number): string {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  const angle = Math.atan2(dy, dx);
  const head = Math.max(strokeWidth * 4.5, Math.min(len * 0.38, 28));
  const wing = Math.PI / 6.5;
  const ax = x2 - head * Math.cos(angle - wing);
  const ay = y2 - head * Math.sin(angle - wing);
  const bx = x2 - head * Math.cos(angle + wing);
  const by = y2 - head * Math.sin(angle + wing);
  const n = (v: number) => Number(v.toFixed(2));
  return `M ${n(x1)} ${n(y1)} L ${n(x2)} ${n(y2)} M ${n(x2)} ${n(y2)} L ${n(ax)} ${n(ay)} M ${n(x2)} ${n(y2)} L ${n(bx)} ${n(by)}`;
}

export function ScreenshotDialog({ sourceCanvas, onClose, onCapture, onDone }: Props) {
  const surfaceRef = useRef<HTMLDivElement>(null);
  const [stageHost, setStageHost] = useState<HTMLDivElement | null>(null);
  const fabricRef = useRef<Canvas | null>(null);
  const objectsRef = useRef<FabricObject[]>([]);
  const previewRef = useRef<FabricObject | null>(null);
  const drawStartRef = useRef<{ x: number; y: number; mode: Exclude<Tool, 'brush' | 'text'> } | null>(null);
  const toolRef = useRef<Tool>('rect');
  const colorRef = useRef(COLORS[0].value);
  const strokeWidthRef = useRef(STROKE_WIDTHS[1].value);

  const selectionRef = useRef<Selection | null>(null);
  const dragRef = useRef<{ startX: number; startY: number; box: Rect } | null>(null);

  const [step, setStep] = useState<Step>('select');
  const [selection, setSelection] = useState<Selection | null>(null);
  const [baseCanvas, setBaseCanvas] = useState<HTMLCanvasElement | null>(null);
  const [sourceSize, setSourceSize] = useState('');
  const [tool, setTool] = useState<Tool>('rect');
  const [color, setColor] = useState(COLORS[0].value);
  const [strokeWidth, setStrokeWidth] = useState(STROKE_WIDTHS[1].value);
  const [annotationCount, setAnnotationCount] = useState(0);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [action, setAction] = useState<'idle' | 'copy' | 'save' | 'send'>('idle');
  const statusTimerRef = useRef<number | null>(null);

  const flashStatus = useCallback((text: string) => {
    if (statusTimerRef.current) window.clearTimeout(statusTimerRef.current);
    setStatus(text);
    statusTimerRef.current = window.setTimeout(() => setStatus(''), 2600);
  }, []);

  useEffect(() => () => {
    if (statusTimerRef.current) window.clearTimeout(statusTimerRef.current);
  }, []);

  const previewURL = useMemo(
    () => (sourceCanvas ? sourceCanvas.toDataURL('image/png') : ''),
    [sourceCanvas],
  );

  const resetSelection = useCallback(() => {
    selectionRef.current = null;
    setSelection(null);
    setError('');
  }, []);

  const resetEditor = useCallback(() => {
    objectsRef.current = [];
    previewRef.current = null;
    drawStartRef.current = null;
    fabricRef.current = null;
    setAnnotationCount(0);
    setBaseCanvas(null);
    setError('');
    setStatus('');
    setAction('idle');
  }, []);

  // 每次打开新的页面截图时重置到框选阶段
  useEffect(() => {
    if (!sourceCanvas) return;
    setStep('select');
    resetSelection();
    resetEditor();
    setTool('rect');
    toolRef.current = 'rect';
    setSourceSize(`${sourceCanvas.width} × ${sourceCanvas.height}`);
  }, [sourceCanvas, resetSelection, resetEditor]);

  // 初始化 Fabric 标注画布：支持矩形、椭圆圈选、箭头、画笔与文字
  useEffect(() => {
    if (step !== 'annotate' || !baseCanvas || !stageHost) return undefined;
    stageHost.replaceChildren();
    const canvasEl = document.createElement('canvas');
    stageHost.appendChild(canvasEl);

    const srcW = Math.max(1, baseCanvas.width);
    const srcH = Math.max(1, baseCanvas.height);
    const maxW = Math.max(220, Math.min(window.innerWidth - 24, 1600));
    const maxH = Math.max(160, window.innerHeight - 240);
    const fit = Math.min(1, maxW / srcW, maxH / srcH);
    const displayW = Math.max(1, Math.round(srcW * fit));
    const displayH = Math.max(1, Math.round(srcH * fit));

    const canvas = new Canvas(canvasEl, {
      width: displayW,
      height: displayH,
      selection: false,
      preserveObjectStacking: true,
      enableRetinaScaling: false,
      backgroundColor: '#000000',
    });
    fabricRef.current = canvas;
    objectsRef.current = [];
    setAnnotationCount(0);

    const background = new FabricImage(baseCanvas, {
      left: 0,
      top: 0,
      originX: 'left',
      originY: 'top',
      scaleX: displayW / srcW,
      scaleY: displayH / srcH,
      selectable: false,
      evented: false,
      hoverCursor: 'default',
    });
    canvas.add(background);

    const brush = new PencilBrush(canvas);
    brush.color = colorRef.current;
    brush.width = strokeWidthRef.current;
    canvas.freeDrawingBrush = brush;

    const markObject = (obj: FabricObject) => {
      obj.set({ selectable: false, evented: false });
      objectsRef.current = [...objectsRef.current, obj];
      setAnnotationCount(objectsRef.current.length);
    };

    const onPathCreated = (opt: { path?: FabricObject }) => {
      const path = opt.path;
      if (!path) return;
      markObject(path);
    };
    canvas.on('path:created', onPathCreated);

    const onMouseDown = (opt: { e: Event; scenePoint?: { x: number; y: number } }) => {
      const activeTool = toolRef.current;
      if (activeTool === 'brush') return;
      const p = opt.scenePoint ?? canvas.getScenePoint(opt.e as MouseEvent);
      const sw = strokeWidthRef.current;

      if (activeTool === 'text') {
        const active = canvas.getActiveObject();
        if (active instanceof IText && active.isEditing) return;
        const fontSize = Math.max(18, Math.round(Math.min(displayW, displayH) * 0.045));
        const text = new IText('输入文字', {
          left: p.x,
          top: p.y,
          originX: 'left',
          originY: 'top',
          fill: colorRef.current,
          fontSize,
          fontWeight: 600,
          fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
          editable: true,
          selectable: false,
          evented: false,
          hoverCursor: 'text',
        });
        canvas.add(text);
        text.on('editing:exited', () => {
          canvas.discardActiveObject();
          canvas.requestRenderAll();
        });
        markObject(text);
        canvas.setActiveObject(text);
        text.enterEditing();
        text.selectAll();
        canvas.requestRenderAll();
        return;
      }

      drawStartRef.current = { x: p.x, y: p.y, mode: activeTool };
      if (previewRef.current) {
        canvas.remove(previewRef.current);
        previewRef.current = null;
      }

      if (activeTool === 'rect') {
        const rect = new FabricRect({
          left: p.x,
          top: p.y,
          originX: 'left',
          originY: 'top',
          width: 1,
          height: 1,
          fill: 'transparent',
          stroke: colorRef.current,
          strokeWidth: sw,
          strokeUniform: true,
          strokeLineJoin: 'round',
          selectable: false,
          evented: false,
        });
        canvas.add(rect);
        previewRef.current = rect;
      } else if (activeTool === 'ellipse') {
        const ellipse = new Ellipse({
          left: p.x,
          top: p.y,
          originX: 'left',
          originY: 'top',
          rx: 1,
          ry: 1,
          fill: 'transparent',
          stroke: colorRef.current,
          strokeWidth: sw,
          strokeUniform: true,
          selectable: false,
          evented: false,
        });
        canvas.add(ellipse);
        previewRef.current = ellipse;
      } else if (activeTool === 'arrow') {
        const arrow = new Path(arrowPathData(p.x, p.y, p.x + 1, p.y + 1, sw), {
          fill: '',
          stroke: colorRef.current,
          strokeWidth: sw,
          strokeUniform: true,
          strokeLineCap: 'round',
          strokeLineJoin: 'round',
          selectable: false,
          evented: false,
        });
        canvas.add(arrow);
        previewRef.current = arrow;
      }
    };

    const updatePreview = (x: number, y: number) => {
      const start = drawStartRef.current;
      const preview = previewRef.current;
      if (!start || !preview) return;
      const dx = x - start.x;
      const dy = y - start.y;
      if (preview instanceof FabricRect) {
        preview.set({
          left: Math.min(start.x, x),
          top: Math.min(start.y, y),
          width: Math.abs(dx),
          height: Math.abs(dy),
        });
      } else if (preview instanceof Ellipse) {
        preview.set({
          left: Math.min(start.x, x),
          top: Math.min(start.y, y),
          rx: Math.abs(dx) / 2,
          ry: Math.abs(dy) / 2,
        });
      } else if (preview instanceof Path) {
        const replacement = new Path(arrowPathData(start.x, start.y, x, y, strokeWidthRef.current), {
          fill: '',
          stroke: colorRef.current,
          strokeWidth: strokeWidthRef.current,
          strokeUniform: true,
          strokeLineCap: 'round',
          strokeLineJoin: 'round',
          selectable: false,
          evented: false,
        });
        canvas.remove(preview);
        canvas.add(replacement);
        previewRef.current = replacement;
      }
      canvas.requestRenderAll();
    };

    const onMouseMove = (opt: { scenePoint?: { x: number; y: number }; e: Event }) => {
      if (!drawStartRef.current) return;
      const p = opt.scenePoint ?? canvas.getScenePoint(opt.e as MouseEvent);
      updatePreview(p.x, p.y);
    };

    const onMouseUp = (opt: { scenePoint?: { x: number; y: number }; e: Event }) => {
      const start = drawStartRef.current;
      if (!start) return;
      const p = opt.scenePoint ?? canvas.getScenePoint(opt.e as MouseEvent);
      updatePreview(p.x, p.y);
      drawStartRef.current = null;
      const preview = previewRef.current;
      previewRef.current = null;
      if (!preview) return;
      const dx = p.x - start.x;
      const dy = p.y - start.y;
      if (Math.hypot(dx, dy) < 5) {
        canvas.remove(preview);
        canvas.requestRenderAll();
        return;
      }
      markObject(preview);
      canvas.requestRenderAll();
    };

    const onMouseLeave = () => {
      if (!drawStartRef.current || !previewRef.current) return;
      const preview = previewRef.current;
      previewRef.current = null;
      drawStartRef.current = null;
      if (preview instanceof FabricRect ? preview.width < 5 || preview.height < 5 : true) {
        canvas.remove(preview);
      } else {
        markObject(preview);
      }
      canvas.requestRenderAll();
    };

    canvas.on('mouse:down', onMouseDown);
    canvas.on('mouse:move', onMouseMove);
    canvas.on('mouse:up', onMouseUp);
    canvas.on('mouse:out', onMouseLeave);

    return () => {
      canvas.off('path:created', onPathCreated);
      canvas.off('mouse:down', onMouseDown);
      canvas.off('mouse:move', onMouseMove);
      canvas.off('mouse:up', onMouseUp);
      canvas.off('mouse:out', onMouseLeave);
      fabricRef.current = null;
      objectsRef.current = [];
      previewRef.current = null;
      drawStartRef.current = null;
      canvas.dispose();
      stageHost.replaceChildren();
    };
  }, [step, baseCanvas, stageHost]);

  // 工具栏状态同步到 Fabric 画布（画笔/文字光标/自由绘制）
  useEffect(() => {
    toolRef.current = tool;
    colorRef.current = color;
    strokeWidthRef.current = strokeWidth;
    const canvas = fabricRef.current;
    if (!canvas) return;
    canvas.isDrawingMode = tool === 'brush';
    canvas.selection = false;
    canvas.defaultCursor = tool === 'text' ? 'text' : 'crosshair';
    const brush = canvas.freeDrawingBrush;
    if (brush) {
      brush.color = color;
      brush.width = strokeWidth;
    }
    if (tool !== 'text') {
      const active = canvas.getActiveObject();
      if (active instanceof IText) {
        if (active.isEditing) active.exitEditing();
        canvas.discardActiveObject();
      }
    }
    canvas.requestRenderAll();
  }, [tool, color, strokeWidth, step, baseCanvas]);

  const close = () => {
    resetSelection();
    resetEditor();
    setStep('select');
    onClose();
  };

  const updateSelection = (startX: number, startY: number, curX: number, curY: number, box: Rect) => {
    const x1 = clamp(curX, box.left, box.left + box.width);
    const y1 = clamp(curY, box.top, box.top + box.height);
    const x = Math.min(startX, x1);
    const y = Math.min(startY, y1);
    const next = { x, y, w: Math.abs(x1 - startX), h: Math.abs(y1 - startY) };
    selectionRef.current = next;
    setSelection(next);
  };

  const cutSelection = () => {
    const surface = surfaceRef.current;
    const sel = selectionRef.current;
    if (!sourceCanvas || !surface) return;
    if (!sel || sel.w < 8 || sel.h < 8) {
      setError('请先在画面上按住拖动，框选需要截取的区域');
      return;
    }
    const naturalW = sourceCanvas.width;
    const naturalH = sourceCanvas.height;
    if (!naturalW || !naturalH) {
      setError('页面截图尚未生成完成，请稍候重试');
      return;
    }
    const box = contentRect(surface, naturalW, naturalH);
    if (!box.width || !box.height) {
      setError('无法计算截图区域，请重试');
      return;
    }
    const scaleX = naturalW / box.width;
    const scaleY = naturalH / box.height;
    const sx = clamp((sel.x - box.left) * scaleX, 0, naturalW - 1);
    const sy = clamp((sel.y - box.top) * scaleY, 0, naturalH - 1);
    const sw = clamp(sel.w * scaleX, 1, naturalW - sx);
    const sh = clamp(sel.h * scaleY, 1, naturalH - sy);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(sw));
    canvas.height = Math.max(1, Math.round(sh));
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      setError('当前浏览器无法创建画布，请更换浏览器重试');
      return;
    }
    ctx.drawImage(sourceCanvas, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    setBaseCanvas(canvas);
    setSourceSize(`${canvas.width} × ${canvas.height}`);
    selectionRef.current = null;
    setSelection(null);
    setError('');
    setTool('rect');
    toolRef.current = 'rect';
    setStep('annotate');
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (step !== 'select' || !e.isPrimary) return;
    const surface = surfaceRef.current;
    if (!surface || !sourceCanvas) return;
    const surfaceBox = surface.getBoundingClientRect();
    const box = contentRect(surface, sourceCanvas.width, sourceCanvas.height);
    const curX = e.clientX - surfaceBox.left;
    const curY = e.clientY - surfaceBox.top;
    const startX = clamp(curX, box.left, box.left + box.width);
    const startY = clamp(curY, box.top, box.top + box.height);
    dragRef.current = { startX, startY, box };
    updateSelection(startX, startY, startX, startY, box);
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* 忽略 */ }
    setError('');
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const surface = surfaceRef.current;
    if (!drag || !surface) return;
    const surfaceBox = surface.getBoundingClientRect();
    updateSelection(drag.startX, drag.startY, e.clientX - surfaceBox.left, e.clientY - surfaceBox.top, drag.box);
  };

  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* 已释放 */ }
    const current = selectionRef.current;
    if (!current || current.w < 8 || current.h < 8) {
      resetSelection();
      return;
    }
    // 类似微信截图：松开鼠标即进入标注编辑
    cutSelection();
  };

  const reselect = () => {
    resetEditor();
    resetSelection();
    setSourceSize(sourceCanvas ? `${sourceCanvas.width} × ${sourceCanvas.height}` : '');
    setTool('rect');
    toolRef.current = 'rect';
    setStep('select');
  };

  const undo = () => {
    const canvas = fabricRef.current;
    const last = objectsRef.current[objectsRef.current.length - 1];
    if (!canvas || !last) return;
    if (last instanceof IText && last.isEditing) last.exitEditing();
    canvas.remove(last);
    objectsRef.current = objectsRef.current.slice(0, -1);
    setAnnotationCount(objectsRef.current.length);
    canvas.discardActiveObject();
    canvas.requestRenderAll();
  };

  const clearAll = () => {
    const canvas = fabricRef.current;
    if (!canvas) return;
    for (const obj of objectsRef.current) canvas.remove(obj);
    objectsRef.current = [];
    setAnnotationCount(0);
    canvas.discardActiveObject();
    canvas.requestRenderAll();
  };

  const exportBlob = async (): Promise<Blob> => {
    const canvas = fabricRef.current;
    if (!canvas || !baseCanvas) throw new Error('截图尚未准备好');
    const active = canvas.getActiveObject();
    if (active instanceof IText && active.isEditing) active.exitEditing();
    canvas.discardActiveObject();
    canvas.requestRenderAll();
    // 按原始像素比例导出，标注清晰度不因预览缩放而损失
    const exportScale = Math.max(1, baseCanvas.width / Math.max(1, canvas.getWidth()));
    const blob = await canvas.toBlob({ format: 'png', multiplier: exportScale, enableRetinaScaling: false });
    if (!blob) throw new Error('empty');
    return blob;
  };

  const copyImage = async () => {
    if (action !== 'idle') return;
    setAction('copy');
    setError('');
    try {
      const blob = await exportBlob();
      if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
        throw new Error('当前浏览器不支持复制图片，请使用 HTTPS/localhost 或改用保存');
      }
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      if (onDone) {
        close();
        onDone('截图已复制到剪贴板');
      } else {
        flashStatus('已复制到剪贴板');
      }
    } catch (err) {
      setError(`复制失败：${err instanceof Error ? err.message : '请检查剪贴板权限'}`);
    } finally {
      setAction('idle');
    }
  };

  const saveImage = async () => {
    if (action !== 'idle') return;
    setAction('save');
    setError('');
    try {
      const blob = await exportBlob();
      const file = toFile(blob);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = file.name;
      link.style.display = 'none';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      if (onDone) {
        close();
        onDone(`截图已保存为 ${file.name}`);
      } else {
        flashStatus(`已保存 ${file.name}`);
      }
    } catch (err) {
      setError(`保存失败：${err instanceof Error ? err.message : '请重试'}`);
    } finally {
      setAction('idle');
    }
  };

  const confirmSend = async () => {
    if (!fabricRef.current || !baseCanvas || action !== 'idle') return;
    setAction('send');
    setError('');
    try {
      const blob = await exportBlob();
      const file = toFile(blob);
      onCapture(file);
    } catch (err) {
      setError(`截图生成失败：${err instanceof Error ? err.message : '请重试'}`);
      setAction('idle');
    }
  };

  // 微信桌面端风格快捷键：Ctrl/⌘+C 复制、Ctrl/⌘+S 保存、Ctrl/⌘+Z 撤销
  useEffect(() => {
    if (!sourceCanvas || step !== 'annotate') return undefined;
    const handler = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      const active = fabricRef.current?.getActiveObject();
      if (active instanceof IText && active.isEditing) return;
      const key = e.key.toLowerCase();
      if (key === 'c') {
        e.preventDefault();
        void copyImage();
      } else if (key === 's') {
        e.preventDefault();
        void saveImage();
      } else if (key === 'z') {
        e.preventDefault();
        undo();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  });

  const selectionScale = sourceCanvas && surfaceRef.current
    ? sourceCanvas.width / Math.max(1, contentRect(surfaceRef.current, sourceCanvas.width, sourceCanvas.height).width)
    : 1;
  const selectionLabel = selection && selection.w > 4 && selection.h > 4
    ? `${Math.round(selection.w * selectionScale)} × ${Math.round(selection.h * selectionScale)}`
    : '';

  return (
    <Dialog
      open={Boolean(sourceCanvas)}
      fullScreen
      transitionDuration={0}
      onClose={close}
      sx={{ '& .MuiDialog-paper': { bgcolor: '#070b12', color: '#fff' } }}
    >
      <Box data-testid="screenshot-dialog" sx={{ height: '100dvh', display: 'flex', flexDirection: 'column', bgcolor: '#070b12' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 2, py: 1, borderBottom: '1px solid rgba(255,255,255,.09)', flexShrink: 0 }}>
          <ContentCut sx={{ color: '#4aa8ff' }} />
          <Box sx={{ minWidth: 0, flexGrow: 1 }}>
            <Typography sx={{ fontWeight: 650 }} noWrap>{step === 'select' ? '截图' : '标注截图'}</Typography>
            <Typography variant="caption" sx={{ color: 'rgba(255,255,255,.62)' }} noWrap>
              {step === 'select' ? '拖动框选截图区域，松开后进入微信风格标注工具栏' : `已截取 ${sourceSize || '图片'} · 标注后可复制、保存或发送`}
            </Typography>
          </Box>
          <IconButton aria-label="关闭截图" onClick={close} sx={{ color: '#fff' }}><Close /></IconButton>
        </Box>

        {step === 'select' ? (
          <>
            <Box sx={{ position: 'relative', flexGrow: 1, minHeight: 0, overflow: 'hidden', bgcolor: '#000' }}>
              <Box
                ref={surfaceRef}
                data-testid="screenshot-surface"
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
                sx={{ position: 'absolute', inset: 0, cursor: 'crosshair', touchAction: 'none', userSelect: 'none' }}
              >
                {previewURL && (
                  <img
                    data-testid="screenshot-page-image"
                    src={previewURL}
                    alt="当前页面截图"
                    draggable={false}
                    style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain', pointerEvents: 'none', userSelect: 'none', background: '#000' }}
                  />
                )}
                {selection && (selection.w > 0 || selection.h > 0) && (
                  <Box
                    data-testid="screenshot-selection"
                    sx={{
                      position: 'absolute', left: selection.x, top: selection.y, width: selection.w, height: selection.h,
                      border: '2px solid #027AFF', boxShadow: '0 0 0 9999px rgba(0,0,0,.48)', pointerEvents: 'none',
                      '&::before, &::after': { content: '""', position: 'absolute', width: 8, height: 8, borderColor: '#fff', borderStyle: 'solid' },
                      '&::before': { left: -3, top: -3, borderWidth: '2px 0 0 2px' },
                      '&::after': { right: -3, bottom: -3, borderWidth: '0 2px 2px 0' },
                    }}
                  />
                )}
                {selection && selectionLabel && (
                  <Box
                    data-testid="screenshot-selection-size"
                    sx={{
                      position: 'absolute', left: selection.x + 6, top: selection.y + 6, px: 0.75, py: 0.2,
                      bgcolor: 'rgba(0,0,0,.68)', color: '#fff', borderRadius: 1, fontSize: 12,
                      fontVariantNumeric: 'tabular-nums', pointerEvents: 'none',
                    }}
                  >
                    {selectionLabel}
                  </Box>
                )}
              </Box>
            </Box>
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              spacing={1}
              sx={{ alignItems: 'center', justifyContent: 'flex-end', px: 2, py: 1.25, borderTop: '1px solid rgba(255,255,255,.1)', flexShrink: 0 }}
            >
              {error && <Typography data-testid="screenshot-error" role="alert" variant="body2" sx={{ color: '#ff8a80', flexGrow: 1, alignSelf: 'center' }}>{error}</Typography>}
              <Typography variant="caption" sx={{ color: 'rgba(255,255,255,.55)', flexGrow: 1, display: { xs: 'none', sm: 'block' } }}>
                按住拖动框选截图区域，松开鼠标后即可标注、复制、保存或发送
              </Typography>
              <Button color="inherit" onClick={close}>取消</Button>
            </Stack>
          </>
        ) : (
          <Box sx={{ flexGrow: 1, minHeight: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 1, p: { xs: 1, sm: 2 }, bgcolor: '#070b12', overflow: 'auto' }}>
            <Box
              ref={setStageHost}
              data-testid="screenshot-editor"
              data-annotations={annotationCount}
              sx={{
                flexShrink: 0,
                '& .canvas-container': { boxShadow: '0 12px 40px rgba(0,0,0,.55)', borderRadius: '3px', overflow: 'hidden' },
                touchAction: 'none', userSelect: 'none',
              }}
            />

            <Box
              data-testid="screenshot-toolbar"
              sx={{
                width: 'fit-content', maxWidth: '100%', flexShrink: 0,
                bgcolor: '#181c23', border: '1px solid rgba(255,255,255,.14)', borderRadius: '10px',
                boxShadow: '0 10px 30px rgba(0,0,0,.5)', px: 1, py: 0.75,
              }}
            >
              {(error || status) && (
                <Typography
                  data-testid={error ? 'screenshot-error' : 'screenshot-status'}
                  role={error ? 'alert' : 'status'}
                  variant="body2"
                  sx={{ color: error ? '#ff8a80' : '#7ee2b8', textAlign: 'center', mb: 0.5, fontSize: 12 }}
                >
                  {error || status}
                </Typography>
              )}
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.4, alignItems: 'center', justifyContent: 'center' }}>
                {TOOLS.map((item) => (
                  <Tooltip key={item.key} title={item.label}>
                    <IconButton
                      aria-label={item.label}
                      aria-pressed={tool === item.key}
                      data-testid={item.testId}
                      onClick={() => setTool(item.key)}
                      size="small"
                      sx={{
                        width: 34, height: 34,
                        color: tool === item.key ? '#fff' : 'rgba(255,255,255,.68)',
                        bgcolor: tool === item.key ? 'rgba(2,122,255,.34)' : 'transparent',
                        borderRadius: 1.2,
                        '&:hover': { bgcolor: 'rgba(255,255,255,.1)' },
                      }}
                    >
                      {item.icon}
                    </IconButton>
                  </Tooltip>
                ))}
                <Box sx={{ width: '1px', height: 22, bgcolor: 'rgba(255,255,255,.16)', mx: 0.4 }} />
                {COLORS.map((item) => (
                  <Tooltip key={item.value} title={item.label}>
                    <IconButton
                      aria-label={`颜色 ${item.label}`}
                      aria-pressed={color === item.value}
                      data-testid={`screenshot-color-${item.value.slice(1)}`}
                      onClick={() => setColor(item.value)}
                      sx={{
                        width: 26, height: 26, p: 0,
                        border: color === item.value ? '2px solid #fff' : '2px solid transparent',
                        '&:hover': { bgcolor: 'rgba(255,255,255,.08)' },
                      }}
                    >
                      <Box sx={{ width: 16, height: 16, borderRadius: '50%', bgcolor: item.value, border: item.value === '#ffffff' ? '1px solid rgba(0,0,0,.25)' : 'none' }} />
                    </IconButton>
                  </Tooltip>
                ))}
                <Box sx={{ width: '1px', height: 22, bgcolor: 'rgba(255,255,255,.16)', mx: 0.4 }} />
                {STROKE_WIDTHS.map((item) => (
                  <Tooltip key={item.value} title={`线条${item.label}`}>
                    <IconButton
                      aria-label={`线条${item.label}`}
                      aria-pressed={strokeWidth === item.value}
                      data-testid={`screenshot-width-${item.value}`}
                      onClick={() => setStrokeWidth(item.value)}
                      sx={{
                        width: 26, height: 26,
                        bgcolor: strokeWidth === item.value ? 'rgba(2,122,255,.34)' : 'transparent',
                        '&:hover': { bgcolor: 'rgba(255,255,255,.1)' },
                      }}
                    >
                      <Box sx={{ width: Math.max(4, item.value * 1.3), height: Math.max(4, item.value * 1.3), borderRadius: '50%', bgcolor: '#fff' }} />
                    </IconButton>
                  </Tooltip>
                ))}
                <Box sx={{ width: '1px', height: 22, bgcolor: 'rgba(255,255,255,.16)', mx: 0.4 }} />
                <Tooltip title="撤销上一步（Ctrl+Z）">
                  <span>
                    <IconButton aria-label="撤销上一步" data-testid="screenshot-undo" disabled={annotationCount === 0} onClick={undo} size="small" sx={{ color: '#fff' }}>
                      <Undo fontSize="small" />
                    </IconButton>
                  </span>
                </Tooltip>
                <Tooltip title="清空标注">
                  <span>
                    <IconButton aria-label="清空标注" data-testid="screenshot-clear" disabled={annotationCount === 0} onClick={clearAll} size="small" sx={{ color: '#fff' }}>
                      <ClearAll fontSize="small" />
                    </IconButton>
                  </span>
                </Tooltip>
                <Tooltip title="重新框选">
                  <IconButton aria-label="重新框选" data-testid="screenshot-reselect" onClick={reselect} size="small" sx={{ color: 'rgba(255,255,255,.78)' }}>
                    <Replay fontSize="small" />
                  </IconButton>
                </Tooltip>

                <Box sx={{ width: '1px', height: 22, bgcolor: 'rgba(255,255,255,.16)', mx: 0.6 }} />

                <Button
                  size="small"
                  color="inherit"
                  data-testid="screenshot-copy"
                  disabled={action !== 'idle'}
                  startIcon={action === 'copy' ? <CircularProgress size={14} color="inherit" /> : <ContentCopyOutlined fontSize="small" />}
                  onClick={() => void copyImage()}
                  sx={{ px: 1, minWidth: 0, color: '#fff', whiteSpace: 'nowrap' }}
                >
                  复制
                </Button>
                <Button
                  size="small"
                  color="inherit"
                  data-testid="screenshot-save"
                  disabled={action !== 'idle'}
                  startIcon={action === 'save' ? <CircularProgress size={14} color="inherit" /> : <DownloadOutlined fontSize="small" />}
                  onClick={() => void saveImage()}
                  sx={{ px: 1, minWidth: 0, color: '#fff', whiteSpace: 'nowrap' }}
                >
                  保存
                </Button>
                <Button
                  size="small"
                  color="inherit"
                  data-testid="screenshot-cancel"
                  startIcon={<Close fontSize="small" />}
                  onClick={close}
                  sx={{ px: 1, minWidth: 0, color: 'rgba(255,255,255,.82)', whiteSpace: 'nowrap' }}
                >
                  取消
                </Button>
                <Button
                  size="small"
                  variant="contained"
                  startIcon={action === 'send' ? <CircularProgress size={14} color="inherit" /> : <Send fontSize="small" />}
                  disabled={action !== 'idle'}
                  onClick={() => void confirmSend()}
                  data-testid="screenshot-send"
                  sx={{ px: 1.25, minWidth: 0, whiteSpace: 'nowrap' }}
                >
                  {action === 'send' ? '发送中…' : '发送'}
                </Button>
              </Box>
              <Typography variant="caption" sx={{ display: { xs: 'none', sm: 'block' }, mt: 0.3, textAlign: 'center', color: 'rgba(255,255,255,.42)', fontSize: 11 }}>
                微信桌面端风格菜单：标注后可直接复制、保存为 PNG，或发送到当前聊天
              </Typography>
            </Box>
          </Box>
        )}
      </Box>
    </Dialog>
  );
}