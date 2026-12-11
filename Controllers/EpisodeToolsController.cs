using AnimeWiki.Api.Data;
using AnimeWiki.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace AnimeWiki.Api.Controllers;

/// <summary>Інструменти серій для всього каталогу (тільки Admin).</summary>
[ApiController]
[Route("api/admin/episodes")]
[Authorize(Roles = "Admin")]
public class EpisodeToolsController(AppDbContext db, IWebHostEnvironment env) : ControllerBase
{
    /// <summary>
    /// Для КОЖНОГО аніме створює серії 1…N. Демо-відео серіям без відео додається лише за явним ?demo=true.
    /// Справжні відео та вже створені серії не чіпаються.
    /// </summary>
    [HttpPost("prepare-all")]
    public async Task<IActionResult> PrepareAll([FromQuery] string? demo = null, CancellationToken ct = default)
    {
        var withDemo = (demo is "1" or "true" or "True" or "yes") && EpisodeCatalog.DemoExists(env.ContentRootPath);
        var (created, attached) = await EpisodeCatalog.PrepareAsync(db, null, withDemo, ct);
        return Ok(new { created, demo = attached });
    }
}
