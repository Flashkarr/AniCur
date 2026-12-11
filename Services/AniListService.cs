using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using AnimeWiki.Api.DTOs.AniList;

namespace AnimeWiki.Api.Services;

public class AniListService
{
    private readonly HttpClient _httpClient;

    public AniListService(HttpClient httpClient)
    {
        _httpClient = httpClient;
        _httpClient.BaseAddress = new Uri("https://graphql.anilist.co");
    }

    public async Task<AniListMedia?> GetAnimeByIdAsync(int aniListId, CancellationToken cancellationToken = default)
    {
        const string query = """
            query ($id: Int) {
              Media(id: $id, type: ANIME) {
                id
                idMal
                title { romaji english native }
                description
                coverImage { extraLarge large }
                episodes
                streamingEpisodes { title thumbnail url site }
                averageScore
                genres
                startDate { year month }
                countryOfOrigin
                duration
                isAdult
                bannerImage
                trailer { id site }
                staff(sort: RELEVANCE, perPage: 25) {
                  edges { role node { name { full } } }
                }
                characters(sort: [ROLE, RELEVANCE], perPage: 15) {
                  edges {
                    voiceActors(language: JAPANESE) { name { full } }
                  }
                  nodes {
                    id
                    name { full native }
                    image { large }
                  }
                }
              }
            }
            """;

        var requestBody = new
        {
            query,
            variables = new { id = aniListId }
        };

        using var response = await PostWithRateLimitRetryAsync(requestBody, cancellationToken);

        var result = await response.Content.ReadFromJsonAsync<AniListResponse>(cancellationToken: cancellationToken);
        return result?.Data?.Media;
    }

    public async Task<PopularAnimePage> GetPopularAnimePageAsync(int page, int perPage, CancellationToken cancellationToken)
    {
        const string query = """
            query ($page: Int!, $perPage: Int!) {
              Page(page: $page, perPage: $perPage) {
                pageInfo { hasNextPage }
                media(type: ANIME, sort: POPULARITY_DESC, isAdult: false) { id }
              }
            }
            """;

        using var response = await PostWithRateLimitRetryAsync(new
        {
            query,
            variables = new { page, perPage }
        }, cancellationToken);

        using var document = await response.Content.ReadFromJsonAsync<JsonDocument>(cancellationToken: cancellationToken)
            ?? throw new HttpRequestException("AniList повернув порожню відповідь.");

        if (!document.RootElement.TryGetProperty("data", out var data) ||
            !data.TryGetProperty("Page", out var resultPage) ||
            resultPage.ValueKind != JsonValueKind.Object)
            throw new HttpRequestException("AniList повернув некоректний список аніме.");

        var ids = resultPage.GetProperty("media").EnumerateArray()
            .Select(item => item.GetProperty("id").GetInt32())
            .Where(id => id > 0)
            .Distinct()
            .ToArray();

        var hasNextPage = resultPage.GetProperty("pageInfo").GetProperty("hasNextPage").GetBoolean();
        return new PopularAnimePage(ids, hasNextPage);
    }

    private async Task<HttpResponseMessage> PostWithRateLimitRetryAsync(object payload, CancellationToken cancellationToken)
    {
        for (var attempt = 1; attempt <= 5; attempt++)
        {
            var response = await _httpClient.PostAsJsonAsync("", payload, cancellationToken);
            if (response.StatusCode != HttpStatusCode.TooManyRequests || attempt == 5)
            {
                try
                {
                    response.EnsureSuccessStatusCode();
                    return response;
                }
                catch
                {
                    response.Dispose();
                    throw;
                }
            }

            var seconds = response.Headers.RetryAfter?.Delta?.TotalSeconds ?? 65;
            response.Dispose();
            await Task.Delay(TimeSpan.FromSeconds(Math.Clamp(seconds, 3, 120)), cancellationToken);
        }

        throw new HttpRequestException("AniList недоступний після повторних спроб.");
    }
}

public sealed record PopularAnimePage(IReadOnlyList<int> Ids, bool HasNextPage);
