-- Unit = fakultas/unit kampus = tenant.
-- code harus sama dengan nama grup tenant di Keycloak (dipakai saat isolasi tenant nanti).
CREATE TABLE units (
    id   BIGSERIAL PRIMARY KEY,
    code VARCHAR(50)  NOT NULL UNIQUE,
    name VARCHAR(200) NOT NULL
);

INSERT INTO units (code, name) VALUES
    ('tenant-a', 'Fakultas A'),
    ('tenant-b', 'Fakultas B');