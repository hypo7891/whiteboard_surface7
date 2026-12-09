import './styles.css';
import { App } from './app';

const app = new App();
void app.start();

// 方便除錯：在開發者工具輸入 wb 可以看到整個程式狀態
(window as unknown as { wb: App }).wb = app;
