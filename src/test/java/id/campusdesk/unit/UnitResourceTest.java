package id.campusdesk.unit;

import io.quarkus.test.junit.QuarkusTest;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.hasItems;

@QuarkusTest
class UnitResourceTest {

    // Membuktikan rantai lengkap: Flyway membuat tabel + seed, ORM membaca, REST mengembalikan JSON.
    @Test
    void listReturnsSeededUnits() {
        given().when().get("/api/units")
            .then().statusCode(200)
            .body("code", hasItems("tenant-a", "tenant-b"));
    }
}