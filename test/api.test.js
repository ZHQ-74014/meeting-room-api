import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createApp, createMemoryStore } from "../src/app.js";

let server;
let baseUrl;

before(async () => {
  const app = createApp(createMemoryStore());
  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  await new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
});

test("健康检查返回服务状态", async () => {
  const response = await fetch(`${baseUrl}/api/health`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    status: "ok",
    service: "meeting-room-api"
  });
});

test("可以查询会议室并创建预约", async () => {
  const roomsResponse = await fetch(
    `${baseUrl}/api/rooms?date=2035-06-15&startTime=10:00&endTime=11:00`
  );
  const roomsBody = await roomsResponse.json();
  assert.equal(roomsResponse.status, 200);
  assert.equal(roomsBody.rooms.length, 4);
  assert.equal(roomsBody.rooms.every((room) => room.available), true);

  const createResponse = await fetch(`${baseUrl}/api/reservations`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      roomId: "haitang",
      date: "2035-06-15",
      startTime: "10:00",
      endTime: "11:00",
      organizer: "测试用户",
      title: "项目评审"
    })
  });
  const createBody = await createResponse.json();

  assert.equal(createResponse.status, 201);
  assert.equal(createBody.reservation.roomName, "海棠厅");

  const listResponse = await fetch(`${baseUrl}/api/reservations?date=2035-06-15`);
  const listBody = await listResponse.json();
  assert.equal(listBody.reservations.length, 1);
  assert.equal(listBody.reservations[0].title, "项目评审");
});

test("拒绝同一会议室的重叠预约", async () => {
  const response = await fetch(`${baseUrl}/api/reservations`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      roomId: "haitang",
      date: "2035-06-15",
      startTime: "10:30",
      endTime: "11:30",
      organizer: "另一用户",
      title: "冲突会议"
    })
  });
  const body = await response.json();

  assert.equal(response.status, 409);
  assert.match(body.error, /已被预约/);
});

test("拒绝不合法的时间段", async () => {
  const response = await fetch(`${baseUrl}/api/reservations`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      roomId: "xinghe",
      date: "2035-06-16",
      startTime: "12:00",
      endTime: "11:00",
      organizer: "测试用户",
      title: "错误时间"
    })
  });

  assert.equal(response.status, 400);
});

async function createReservation(overrides = {}) {
  const response = await fetch(`${baseUrl}/api/reservations`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      startTime: "09:00",
      endTime: "10:00",
      organizer: "测试用户",
      title: "待取消会议",
      ...overrides
    })
  });
  assert.equal(response.status, 201);
  return (await response.json()).reservation;
}

function deleteReservation(id) {
  const path = id === undefined
    ? "/api/reservations"
    : `/api/reservations/${encodeURIComponent(id)}`;
  return fetch(`${baseUrl}${path}`, { method: "DELETE" });
}

async function roomAvailability(roomId, date, startTime, endTime) {
  const query = new URLSearchParams({ date, startTime, endTime });
  const response = await fetch(`${baseUrl}/api/rooms?${query}`);
  assert.equal(response.status, 200);
  const body = await response.json();
  return body.rooms.find((room) => room.id === roomId);
}

test("成功删除预约返回 204 且响应体为空", async () => {
  const reservation = await createReservation({
    roomId: "yunshan",
    date: "2035-06-20",
    title: "成功取消用例"
  });

  const response = await deleteReservation(reservation.id);
  assert.equal(response.status, 204);
  assert.equal(await response.text(), "");
});

test("删除后当日预约列表不再返回该预约", async () => {
  const reservation = await createReservation({
    roomId: "chaoxi",
    date: "2035-06-20",
    startTime: "11:00",
    endTime: "12:00",
    title: "列表移除用例"
  });

  const before = await fetch(`${baseUrl}/api/reservations?date=2035-06-20`);
  const beforeBody = await before.json();
  assert.equal(
    beforeBody.reservations.some((item) => item.id === reservation.id),
    true
  );

  const deleted = await deleteReservation(reservation.id);
  assert.equal(deleted.status, 204);

  const after = await fetch(`${baseUrl}/api/reservations?date=2035-06-20`);
  const afterBody = await after.json();
  assert.equal(
    afterBody.reservations.some((item) => item.id === reservation.id),
    false
  );
});

test("删除后原会议室和时段恢复可预约并可重新预约", async () => {
  const slot = {
    roomId: "xinghe",
    date: "2035-06-21",
    startTime: "13:00",
    endTime: "14:00",
    title: "时段释放用例"
  };
  const reservation = await createReservation(slot);

  const busyRoom = await roomAvailability(
    slot.roomId, slot.date, slot.startTime, slot.endTime
  );
  assert.equal(busyRoom.available, false);

  const deleted = await deleteReservation(reservation.id);
  assert.equal(deleted.status, 204);

  const freeRoom = await roomAvailability(
    slot.roomId, slot.date, slot.startTime, slot.endTime
  );
  assert.equal(freeRoom.available, true);

  const recreated = await fetch(`${baseUrl}/api/reservations`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ organizer: "测试用户", ...slot, title: "重新预约用例" })
  });
  assert.equal(recreated.status, 201);
});

test("删除不存在的预约返回 404", async () => {
  const response = await deleteReservation("00000000-0000-4000-8000-000000000000");
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: "预约不存在或已取消" });
});

test("重复删除同一预约时第二次返回 404", async () => {
  const reservation = await createReservation({
    roomId: "chaoxi",
    date: "2035-06-22",
    startTime: "15:00",
    endTime: "16:00",
    title: "重复删除用例"
  });

  const first = await deleteReservation(reservation.id);
  assert.equal(first.status, 204);

  const second = await deleteReservation(reservation.id);
  assert.equal(second.status, 404);
  assert.deepEqual(await second.json(), { error: "预约不存在或已取消" });
});

test("ID 格式不合法返回 400 且不泄露堆栈或内部路径", async () => {
  const response = await deleteReservation("not-a-uuid");
  const text = await response.text();

  assert.equal(response.status, 400);
  const body = JSON.parse(text);
  assert.equal(typeof body.error, "string");
  assert.ok(body.error.length > 0);
  for (const marker of ["at ", "/workspace", "node_modules", "stack", "Error:"]) {
    assert.equal(text.includes(marker), false, `错误响应不应包含 ${marker}`);
  }
});

test("ID 缺失返回 400", async () => {
  const response = await deleteReservation(undefined);
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: "预约 ID 格式不合法" });
});

test("删除一条预约不影响其他预约", async () => {
  const date = "2035-06-23";
  const first = await createReservation({
    roomId: "haitang",
    date,
    startTime: "08:00",
    endTime: "09:00",
    title: "隔离用例 A"
  });
  const second = await createReservation({
    roomId: "xinghe",
    date,
    startTime: "08:00",
    endTime: "09:00",
    title: "隔离用例 B"
  });

  const deleted = await deleteReservation(first.id);
  assert.equal(deleted.status, 204);

  const listResponse = await fetch(`${baseUrl}/api/reservations?date=${date}`);
  const listBody = await listResponse.json();
  assert.equal(
    listBody.reservations.some((item) => item.id === first.id),
    false
  );
  assert.equal(
    listBody.reservations.some((item) => item.id === second.id),
    true
  );

  const firstRoom = await roomAvailability("haitang", date, "08:00", "09:00");
  assert.equal(firstRoom.available, true);
  const secondRoom = await roomAvailability("xinghe", date, "08:00", "09:00");
  assert.equal(secondRoom.available, false);
});
