import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { APP_NAME } from './config'

// 应用名称按构建环境生效（生产 AIM / 测试 AIM测试版）；运维改 VITE_AIM_APP_NAME 重新构建即可
document.title = APP_NAME

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
