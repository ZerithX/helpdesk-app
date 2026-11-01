package id.campusdesk.unit;

import io.quarkus.hibernate.orm.panache.PanacheEntityBase;
import jakarta.persistence.*;

@Entity
@Table(name = "units")
public class Unit extends PanacheEntityBase {

    // IDENTITY = nilai id dibuat oleh Postgres (BIGSERIAL), sesuai migrasi V1.
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    public Long id;

    @Column(nullable = false, unique = true)
    public String code;

    @Column(nullable = false)
    public String name;
}