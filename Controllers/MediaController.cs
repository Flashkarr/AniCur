using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.AspNetCore.Mvc;

namespace AnimeWiki.Api.Controllers;

/// <summary>Завантаження відеофайлів серій на сервер (тільки Admin). Файли віддаються за адресою /media/videos/…</summary>
[ApiController]
[Route("api/admin/media")]
[Authorize(Roles = "Admin")]
public class MediaController(IWebHostEnvironment env) : ControllerBase
{
    private static readonly string[] Allowed = [".mp4", ".webm", ".m4v"];

    public static string VideoDir(IWebHostEnvironment env) => Path.Combine(env.ContentRootPath, "Media", "videos");

    [HttpPost("video")]
    [DisableRequestSizeLimit]
    [RequestFormLimits(MultipartBodyLengthLimit = long.MaxValue)]
    public async Task<IActionResult> UploadVideo(IFormFile file, CancellationToken ct)
    {
        if (file == null || file.Length == 0) return BadRequest(new { message = "Оберіть відеофайл." });
        var ext = Path.GetExtension(file.FileName).ToLowerInvariant();
        if (!Allowed.Contains(ext))
            return BadRequest(new { message = "Підтримуються лише файли MP4, WebM та M4V." });

        Directory.CreateDirectory(VideoDir(env));
        var name = $"{Guid.NewGuid():N}{ext}";
        await using (var stream = System.IO.File.Create(Path.Combine(VideoDir(env), name)))
            await file.CopyToAsync(stream, ct);
        return Ok(new { url = $"/media/videos/{name}", size = file.Length });
    }
}
