# Task Manager

Next.jsとPostgreSQLを使用した、ユーザー認証付きのタスク管理アプリケーションです。

タスクの作成・編集・削除・進捗管理に加え、期限や優先度の設定、
ダッシュボードによるタスク状況の可視化に対応しています。

チーム開発や継続的な機能拡張を想定し、
**保守性・データ整合性・セキュリティ・テストの自動化**を重視して設計しています。

[アプリケーションを開く](https://my-todo-9h6e.vercel.app/)

---

## 主な機能

- **ユーザー認証**: Clerkを使用したログインとセッション管理
- **タスク管理**：タスクの作成・編集・削除
- **期限・優先度管理**：タスクごとの期限と優先度の設定
- **進捗管理**：完了・未完了のワンクリック切り替え
- **ダッシュボード**：タスク総数・完了・未完了・期限切れの集計表示
- **ユーザー別データ管理**: ログインユーザーごとにTodoを分離

## 技術的特徴

- **認証・認可**：Clerkによる認証とユーザー単位のデータアクセス制御
- **API設計**：HTTPメソッドごとの入力検証、Origin検証、エラーレスポンスの統一
- **データベース管理**：マイグレーションによるスキーマ管理とDB制約によるデータ整合性の確保
- **型安全性**：既存のJavaScriptを維持しながら、TypeScriptを段階的に導入
- **テスト**：単体テストと専用PostgreSQLを使用したDB統合テスト
- **CI**：GitHub Actionsによる静的解析、型チェック、テスト、ビルドの自動化

---

## 技術スタック

| 領域             | 技術                                  |
| ---------------- | ------------------------------------- |
| フロントエンド   | Next.js（Pages Router）/ React        |
| スタイリング     | Tailwind CSS / Framer Motion          |
| バックエンド     | Next.js API Routes                    |
| 言語             | JavaScript / TypeScript               |
| 認証             | Clerk                                 |
| データベース     | Neon PostgreSQL                       |
| マイグレーション | node-pg-migrate                       |
| テスト           | Vitest / Testing Library / PostgreSQL |
| 静的解析         | ESLint / TypeScript                   |
| 開発環境         | Docker / Docker Compose               |
| CI               | GitHub Actions                        |
| デプロイ         | Vercel                                |
| パッケージ管理   | Yarn                                  |

---

## アーキテクチャ

UI、API、認証、データアクセス、入力検証の責務を分離し、
機能変更やテストの影響範囲を限定できる構成にしています。

### ディレクトリ構成

```text
.
├── .github/workflows/  # CI・セキュリティ・本番DBマイグレーション
├── components/         # UIコンポーネント
├── docs/               # 技術仕様・運用手順
├── migrations/         # DBスキーマ変更の管理
├── scripts/            # DB管理・検証スクリプト
└── src/
    ├── __tests__/      # 単体テスト・DB統合テスト
    ├── lib/            # 認証・DB接続・データアクセス
    ├── pages/          # ページ・API Routes
    │   └── api/        # APIエンドポイント
    ├── styles/         # グローバルスタイル
    ├── types/          # ドメイン型定義
    ├── utils/          # 入力検証・エラー処理
    └── proxy.ts        # Clerkミドルウェア
```

## 設計上の課題と取り組み

1. 責務の分離とモジュール化
   API Routes にロジックを書きすぎると、可読性が下がりテストが困難になる。

**取り組み**:
Controller (pages/api): リクエストの受け付けとレスポンス返却に専念。
Service/Data Access (src/lib): DB 操作（SQL クエリ）を分離。
Utility (src/utils): バリデーションやエラー処理を共通化。
Authentication(`src/lib/auth.ts`)へ認証境界を分離
Domain Types(`src/types`)へTodoの型定義を集約

**結果**: API処理、DB処理、入力検証の責務が分かれ、変更やテストの対象を絞りやすくなった。

2. 厳格なバリデーションと安全性
   不正なデータ（空文字、型違い、`null`、想定外フィールド）がDBに混入し、予期せぬエラーやデータ不整合につながる。

**取り組み**:
バリデーションルールを`validation.js`へ集約
APIの入り口で入力値を検証
`POST` / `PUT` / `PATCH` / `DELETE` ごとに必要な入力を分離
リクエスト形式の不備と入力内容の不備を`400 BAD_REQUEST`と`422 VALIDATION_ERROR`に分類
APIエラーは`{error :{ code, message, details }}`形式に統一

**結果**: 不正入力をDB処理前に拒否でき、フロントエンド・バックエンド間のAPI契約が明確になった。
`PATCH`で`null`が送られた場合も`422 VALIDATION_ERROR`として扱い、DB層での想定外エラーを防止する。

3. RESTful APIの適切な実装
   更新処理が曖昧だと、意図しないデータの書き換えや、不完全な更新データによるエラーが発生する。

**取り組み**:
PUT: 編集フォーム保存時に使用。全フィールドを送信し、リソースを完全置換。
PATCH: 完了チェック時に使用。変更差分を送信し、部分更新。
更新可能なフィールドをサーバー側で制限
API失敗時は、フロントエンドの画面状態を元に戻す。

**結果**: 操作の意図に即した更新処理になり、API失敗時に画面だけが成功状態になる問題を防止できる。

4. 認証とユーザー別データの分離
   Todoをユーザー単位で制限しない場合、他ユーザーのデータを取得・更新できる可能性がある

**取り組み**:
Clerkで認証済みユーザーのIDを取得
`/api/todos`の全メソッドで認証を必須化
Todoテーブルへ`user_id`を追加
`user_id`を必須にするDB制約をmigrationで追加
Todoの取得、作成、更新、削除の全クエリで`user_id`を条件に含める

**結果**: Todoがログインユーザー単位で分離され、他ユーザーのTodoを操作できない構成になった。

5. TypeScriptの段階的導入

JavaScriptだけでは、DBレコードやドメインデータの型の不整合を実行時まで検出できない。

**取り組み**:

- `tsconfig.json`を追加
- `yarn typecheck`を追加
- CIで型チェックを実行
- `src/types/todo.ts`へTodo型を定義
- DB接続、クエリ、認証境界をTypeScript化
- `allowJs`を使用し、既存のJavaScriptを維持しながら段階的に移行

**結果**: アプリ全体を一度に変更せず、重要な境界から型安全性を高められる構成になった。

---

## セットアップ（ローカル実行）

### 前提

- Node.js
- Yarn
- Neon PostgreSQLなどの接続先 DB
- Clerk

### 1) 依存関係のインストール

```bash
yarn install
```

### 2) 環境変数

プロジェクトルートに `.env.local` を作成し、`.env.example` を参考に設定します。

```env
# アプリ実行時のDB接続URL
DATABASE_URL="postgresql://USER:PASSWORD@NEON_POOLER_HOST/DBNAME?sslmode=verify-full"

# Clerk
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY="pk_test_example"
CLERK_SECRET_KEY="sk_test_example"

# Todo更新を許可するオリジン
TODO_ALLOWED_ORIGINS="http://localhost:3000"
```

`TODO_ALLOWED_ORIGINS` はブラウザーでアプリを開くオリジンをカンマ区切りで指定します。URLのパスや末尾の `/` は含めません。VercelではPreviewとProductionで個別に設定し、Previewは検証に使うアプリURLのオリジン、Productionは `https://my-todo-9h6e.vercel.app` を設定してください。HTTPはローカルのループバックアドレスに限り指定できます。

#### テスト用環境変数

DB統合テストを実行する場合は、プロジェクトルートに`.env.test`を作成します。

`.env.test.example`を参考に、Productionとは異なるテスト専用DBを設定してください。

```env
# ローカルPostgreSQLを使用する場合
TEST_DATABASE_URL="postgresql://USER:PASSWORD@localhost:5432/my_todo_test?sslmode=disable"

# Neonのテスト専用DBを使用する場合
# TEST_DATABASE_URL="postgresql://USER:PASSWORD@NEON_TEST_HOST/DBNAME?sslmode=verify-full"
```

`TEST_DATABASE_URL`には、Production DBや`DATABASE_URL`と同じ接続先を設定しないでください。

テスト用スクリプトは接続先を検証し、安全ではない接続先を検出した場合は処理を中止します。

### 3) 開発サーバー起動

```bash
yarn dev
```

### 4) Docker で実行

```bash
# 開発サーバー起動（ホットリロード有効）初回 or Dockerfile・依存関係変更時
docker-compose up --build

# 2回目以降
docker-compose up

# 終了時
docker-compose down
```

---

## Database / Migration

### Migrationの方針

- `migrations/`をPostgreSQL schemaの正本とする
- Productionとtestで同じmigrationファイルを使用する
- 適用履歴を`public.schema_migrations`で管理する
- Production migrationは、レビュー済みの`main`から実行する
- Production migrationは、GitHub Environmentの承認後に適用する
- Production DBへテスト用のセットアップ・クリーンアップ処理を実行しない
- 既存migrationを後から書き換えず、新しいmigrationを追加する

Productionへの適用、確認、失敗時の復旧手順は、次の文書を参照してください。

[Database migration runbook](./docs/database-migrations.md)

### Migrationファイルの作成

```bash
yarn db:migration:create <migration-name>
```

作成したmigrationは、テスト専用DBで検証してからレビューしてください。

### テストDBへの適用

```bash
yarn db:migrate:test
```

テストDBの接続先は`.env.test`の`TEST_DATABASE_URL`から取得します。

### Production schemaの確認

```bash
yarn db:verify:production
```

Productionへの適用コマンドは、原則としてGitHub Actionsの`Migrate production database` workflowから実行します。

---

## テスト / 品質管理

```bash
# Lint
yarn lint
# TypeScript
yarn typecheck

# ユニットテスト
yarn test

# カバレッジ取得
yarn test:coverage

#DB統合テスト

yarn test:db

# 単体テストとDB統合テストの一括実行
yarn test:full
```

GitHub Actionsでは、主に次の項目を確認します。

- TypeScript型チェック
- DB migration・統合テスト
- ESLint
- Production build
- 依存関係のセキュリティ監査
- テストカバレッジ
- CodeQLなどのセキュリティチェック

---

## API 仕様

- `/api/todos` は、ログインユーザー自身のTodoの取得・作成・更新・削除を扱います。
- `GET /api/health/db` は、データベースへの接続状態を確認します。

認証要件、リクエスト・レスポンスの例、エラーの詳細は [API仕様書](./docs/api.md) を参照してください。

---

## デプロイ

- Vercel にデプロイ（GitHub 連携）
- `DATABASE_URL` は Vercel 側の環境変数にも設定してください
- Vercel側に`NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`を設定
- Vercel側に`CLERK_SECRET_KEY`を設定
- Production migrationは、GitHub Actionsの承認付きworkflowから実行
- デプロイ後に`GET /api/health/db`でDB接続を確認
- 接続URLや秘密鍵をリポジトリ、Issue、PR、ログへ記載しない

---

## 今後の拡張予定

- UI状態・操作フィードバック
  UIテスト
- 過剰アクセス対策
- App Router移行
