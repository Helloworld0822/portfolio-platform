mod common;

#[tokio::test]
async fn invalid_database_configuration_returns_error() {
    assert!(
        portfolio_blog_api::db::create_pool("invalid connection string")
            .await
            .is_err()
    );
}

#[tokio::test]
async fn concurrent_startup_migrations_are_idempotent() {
    let (pool, _db) = common::setup().await;
    pool.get()
        .await
        .unwrap()
        .batch_execute("DROP SCHEMA public CASCADE; CREATE SCHEMA public")
        .await
        .unwrap();

    let (first, second) = tokio::join!(
        portfolio_blog_api::db::run_migrations(&pool),
        portfolio_blog_api::db::run_migrations(&pool),
    );
    first.expect("first instance migrates successfully");
    second.expect("second instance migrates successfully");
    portfolio_blog_api::db::run_migrations(&pool)
        .await
        .expect("later startups skip applied migrations");

    let conn = pool.get().await.unwrap();
    let row = conn
        .query_one("SELECT COUNT(*) FROM _sqlx_migrations WHERE success", &[])
        .await
        .unwrap();
    let migration_files = std::fs::read_dir("./migrations")
        .unwrap()
        .filter_map(Result::ok)
        .filter(|e| {
            let name = e.file_name();
            let name = name.to_string_lossy();
            name.split('_')
                .next()
                .is_some_and(|n| n.parse::<u32>().is_ok())
        })
        .count() as i64;
    assert_eq!(row.get::<_, i64>(0), migration_files);
    assert!(conn.query("SELECT id FROM posts", &[]).await.is_ok());
}

#[tokio::test]
async fn migration_creates_posts_table() {
    let (pool, _db) = common::setup().await;
    let conn = pool.get().await.expect("get connection");
    let row = conn
        .query_one(
            "SELECT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'posts')",
            &[],
        )
        .await
        .unwrap();
    let exists: bool = row.get(0);

    assert!(exists);
}

#[tokio::test]
async fn posts_table_round_trips_expected_columns() {
    let (pool, _db) = common::setup().await;
    {
        let conn = pool.get().await.expect("get connection");
        conn.execute(
            "INSERT INTO posts (title, excerpt, content_markdown, published)
             VALUES ('Test', 'Excerpt', 'Body', true)",
            &[],
        )
        .await
        .unwrap();
    }

    let conn = pool.get().await.expect("get connection");
    let row = conn
        .query_one(
            "SELECT id, title, published FROM posts WHERE title = 'Test'",
            &[],
        )
        .await
        .unwrap();

    assert!(row.get::<_, i64>(0) > 0);
    assert_eq!(row.get::<_, String>(1), "Test");
    assert!(row.get::<_, bool>(2));
}
