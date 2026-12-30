# API仕様書

## Todo API

`/api/todos` の全メソッドでClerkによる認証が必要です。作成したTodoには認証済みのユーザーIDを記録し、一覧取得・更新・削除ではそのユーザーが所有するTodoだけを対象にします。

### 更新リクエストのOrigin検証

`POST`、`PUT`、`PATCH`、`DELETE` では、認証後に `Origin` を検証します。

- `Origin` が未指定、または値が `null` の場合は `403 FORBIDDEN` を返します。
- 送信元を照合する際に、`TODO_ALLOWED_ORIGINS` が未設定または不正なら `503 SERVICE_UNAVAILABLE` を返します。
- 許可リストが有効で、送信元が許可リストに含まれない場合は `403 FORBIDDEN` を返します。

設定方法は [READMEの環境変数](../README.md#2-環境変数) を参照してください。

### JSON本文と入力制約

`POST`、`PUT`、`PATCH` では、`Content-Type: application/json`（`charset=utf-8` の指定も可）とUTF-8のJSONオブジェクトを送ります。本文の上限は16,384バイトです。

本文が空、不正なUTF-8またはJSON、JSONオブジェクト以外、または想定外のフィールドを含む場合は `400 BAD_REQUEST` を返します。本文の上限を超えた場合は `413 PAYLOAD_TOO_LARGE` を返します。必須フィールドの欠落や型・値の不備は、各メソッドの例外を除き `422 VALIDATION_ERROR` になります。

| フィールド | 入力制約 |
| --- | --- |
| `id` | 先頭ゼロのない正の10進整数の文字列。上限は `9223372036854775807` |
| `title` | 前後の空白を除いた後に1〜100 UTF-16コード単位の文字列 |
| `date` | `YYYY-MM-DD` 形式の実在する日付。年は `0001`〜`9999` |
| `priority` | `low`、`medium`、`high` のいずれか |
| `completed` | JSONの真偽値 |

`title`、`date`、`priority` は前後の空白を除いて検証します。

### GET /api/todos

入力は不要です。`200 OK` でログインユーザーのTodoの配列を返します。

### POST /api/todos

`title`、`date`、`priority` は必須です。`completed` を省略した場合は `false` になります。

```json
{ "title": "Task", "date": "2025-01-01", "priority": "high", "completed": false }
```

`201 Created` で作成したTodoを返します。

### PUT /api/todos

Todoの編集可能な項目をまとめて置き換えます。本文に `id`、`title`、`date`、`priority`、`completed` がすべて必要です。

```json
{ "id": "1", "title": "Edit", "date": "2025-01-01", "priority": "medium", "completed": false }
```

`200 OK` で `message`（`Todo completely replaced`）、`method`（`PUT`）、`todo`（置き換え後のTodo）を含むオブジェクトを返します。

### PATCH /api/todos

本文に `id` と、`title`、`date`、`priority`、`completed` のうち1つ以上が必要です。有効な `id` があり、更新対象のフィールドがない場合は `400 BAD_REQUEST` を返します。フロントエンドでは完了状態の切り替えに使用しています。

```json
{ "id": "1", "completed": true }
```

`200 OK` で更新したTodoを返します。

### DELETE /api/todos

クエリパラメータに `id` を1つ指定します。例は `DELETE /api/todos?id=1` です。同じリクエストで `id` を複数回指定した場合は `400 BAD_REQUEST` を返します。

`200 OK` で以下を返します。

```json
{ "message": "Todo deleted successfully" }
```

## DB接続確認 API

`GET /api/health/db` は、`SELECT 1 AS health` を実行してNeon PostgreSQLへの接続を確認します。応答には `Allow: GET` と `Cache-Control: no-store` が付きます。

### 正常時

`200 OK` を返します。

```json
{
  "status": "ok",
  "checks": {
    "database": "ok"
  }
}
```

### DB接続確認の失敗時

`503 SERVICE_UNAVAILABLE` を返します。レスポンスのメッセージは固定です。

```json
{
  "error": {
    "code": "SERVICE_UNAVAILABLE",
    "message": "Database unavailable"
  }
}
```

### GET以外のメソッド

`405 METHOD_NOT_ALLOWED` を返します。以下は `POST` の場合の例です。

```json
{
  "error": {
    "code": "METHOD_NOT_ALLOWED",
    "message": "Method POST Not Allowed"
  }
}
```

## エラーレスポンス

Todo APIとDB接続確認APIは共通の形式を使用します。`details` は補足情報がある場合に含まれます。

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "title is required",
    "details": {
      "field": "title"
    }
  }
}
```

| HTTPステータス | コード | 主な返却条件 |
| --- | --- | --- |
| 400 | `BAD_REQUEST` | 本文やヘッダーの形式不備、想定外のフィールド、更新フィールドのないPATCHなど |
| 401 | `UNAUTHORIZED` | Todo APIで認証済みのユーザーを取得できない |
| 403 | `FORBIDDEN` | Todo更新時のOriginが未指定、`null`、または許可リストの対象外 |
| 404 | `NOT_FOUND` | 更新・削除の対象が存在しない、または認証済みユーザーの所有範囲外 |
| 405 | `METHOD_NOT_ALLOWED` | エンドポイントが対応していないメソッド |
| 409 | `CONFLICT` | PostgreSQLの一意制約違反（`23505`） |
| 413 | `PAYLOAD_TOO_LARGE` | POST・PUT・PATCHの本文が16,384バイトを超える |
| 422 | `VALIDATION_ERROR` | 必須フィールドの欠落や入力値の型・内容の不備 |
| 500 | `INTERNAL_ERROR` | 想定外のサーバーエラー |
| 503 | `SERVICE_UNAVAILABLE` | DB接続確認に失敗、またはTodo更新時のOrigin許可リストが未設定・不正 |
