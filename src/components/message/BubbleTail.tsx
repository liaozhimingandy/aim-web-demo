import { Box } from '@mui/material';

/**
 * 气泡尖角（Web 版 LineBubbleShape）。
 *
 * 与 Android `core/design/components/LineBubbleShape.kt`、iOS `AimBubbleShape` 用同一组贝塞尔控制点：
 * 尾巴宽 10、根部高约 11.4，从气泡侧边「尖角在上面」的位置甩出一个小尖，
 * 外侧微凸、内侧内凹，形成 iMessage 那种柔和弧线，而不是硬三角。
 *
 * 结构：气泡主体是 border-radius: 16px 的普通盒子；本组件用 10×11.4 的 SVG
 * 贴在主体侧边距页面圆角末端（top: 16px）的位置，右边缘与主体重叠 0.4px，
 * 因此轮廓连续、没有拼接缝。自己发的消息用 scaleX(-1) 镜像到右上角。
 */
const TAIL_PATH = 'M10 11.37 C7.4 7.05 3 6.12 0.6 4.82 Q0 3.92 0.6 3.42 C4.4 3.02 8.6 1 10 0';

export function BubbleTail({ mine, fill, stroke }: { mine: boolean; fill: string; stroke?: string }) {
  return (
    <Box
      component="svg"
      viewBox="0 0 10 11.4"
      aria-hidden="true"
      focusable="false"
      sx={{
        position: 'absolute',
        top: '16px',
        width: '10px',
        height: '11.4px',
        pointerEvents: 'none',
        overflow: 'visible',
        ...(mine ? { right: 0, transform: 'scaleX(-1)' } : { left: 0 }),
      }}
    >
      <path d={`${TAIL_PATH} Z`} fill={fill} />
      {stroke ? (
        <path d={TAIL_PATH} fill="none" stroke={stroke} strokeWidth={1} strokeLinecap="round" strokeLinejoin="round" />
      ) : null}
    </Box>
  );
}

export default BubbleTail;