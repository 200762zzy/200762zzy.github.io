# H7 网页测试台 · v0.5.0-rc1

选择离线模拟、无线 DAP 浏览器直连或桌面配对。直连请在 Edge / Chrome 使用 HTTPS 页面，关闭占用接收器的软件，选择队内 panel-fw-v0 的 firmware.elf 并授权 Horco 接收器。仅本地读取。四轮静止悬空、电机断电、主控供电稳定时先只读连接。同步仅用于兼容空闲板，确认后可能擦写首扇区。实车未验收，禁止落地。桌面配对从 H7Panel 打开网页。

补录显示在记录表中，修改前核对时间、目标和轮程。离开前导出 CSV。模拟数据不可用于标定。

2026-12-24 已用模拟设备检查，未上机。站点 main 从根目录发布，panel.json 由私有面板 catalog.py 生成，禁止提交固件。DAPjs 2.3.0 和 pyOCD 0.47.0 H723 算法指令表的许可见 dap-LICENSE.txt 和 pyocd-LICENSE.txt。
