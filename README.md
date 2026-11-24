# Meeting Room API

会议室预约演示项目的 API 仓库，提供会议室查询、预约创建、预约列表和时间冲突校验。

## 本地运行

```bash
npm install
npm start
```

API 默认监听 `http://localhost:3000`。

## 验证

```bash
npm run check
npm test
```

## 接口

- `GET /api/health`
- `GET /api/rooms?date=YYYY-MM-DD&startTime=HH:mm&endTime=HH:mm`
- `GET /api/reservations?date=YYYY-MM-DD`
- `POST /api/reservations`
- `DELETE /api/reservations/{reservationId}`

预约存在时删除并返回 204（空响应体）；预约不存在或已取消返回 404；ID 缺失或格式不合法返回 400。删除后该会议室与时段立即恢复可预约。

当前数据保存在进程内存中，仅用于 LoopForge 多仓教程演示。容器重启后预约记录会重置。
