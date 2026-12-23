const env = import.meta.env;

// Vite 的 MODE 是环境判断的权威来源：默认 vite build 为 production，开发服务器与 --mode test 等测试构建为非 production。
// 不使用 VITE_AIM_ENV 的默认值推断，避免生产构建读取 .env 里的 development 而误开启开发工具。
export const IS_PRODUCTION = env.MODE === 'production';
export const IS_DEV_TEST_ENV = !IS_PRODUCTION;
export const AIM_ENV = IS_PRODUCTION ? 'production' : ((env.VITE_AIM_ENV as string) || 'development');

// 应用名称按构建环境区分：生产 AIM，测试 AIM测试版。
// 运维可直接改 VITE_AIM_APP_NAME（构建期变量）后重新构建，无需改代码。
const configuredAppName = ((env.VITE_AIM_APP_NAME as string) || '').trim();
export const APP_NAME = configuredAppName || (IS_PRODUCTION ? 'AIM' : 'AIM测试版');

export const API_URL = (env.VITE_AIM_API_URL as string) || '/api';
const wsScheme = typeof location !== 'undefined' && location.protocol === 'https:' ? 'wss:' : 'ws:';
const defaultGateway = typeof location !== 'undefined' ? `${wsScheme}//${location.host}/gateway` : 'ws://127.0.0.1:5173/gateway';
export const GATEWAY_URL = (env.VITE_AIM_GATEWAY_URL as string) || defaultGateway;
export const BROKER_URL = (env.VITE_AIM_BROKER_URL as string) || '/broker';

// 登录方式边界：生产环境只允许扫码登录（浏览器永远不接触 Logto 与账号密码）；
// 测试/开发环境额外允许直接填 AIM Token，并可配置开发服务器地址。
export const ALLOW_QR_LOGIN = true;
export const ALLOW_TOKEN_LOGIN = IS_DEV_TEST_ENV;
export const ALLOW_SERVER_CONFIG = IS_DEV_TEST_ENV;

export const PLATFORM_ID = 5;
export const ENABLE_DEVTOOLS = IS_DEV_TEST_ENV;
export const APP_VERSION = '0.1.0';
