package id.campusdesk.unit;

import io.quarkus.panache.common.Sort;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import java.util.List;

@Path("/api/units")
@Produces(MediaType.APPLICATION_JSON)
public class UnitResource {

    // Skeleton: belum ada auth. Di minggu 2 endpoint ini dilindungi OIDC
    // dan entity diganti DTO supaya struktur tabel tidak bocor ke API.
    @GET
    public List<Unit> list() {
        return Unit.listAll(Sort.by("code"));
    }
}