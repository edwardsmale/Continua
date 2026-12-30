using System.Diagnostics;
using Microsoft.AspNetCore.Mvc;

namespace Continua.Controllers;

/// <summary>
/// Serves the player, which is the site's only page, and the page shown for an unhandled exception.
/// </summary>
public class HomeController : Controller
{
    [HttpGet("/")]
    public IActionResult Index() => this.View();

    /// <summary>
    /// The page an unhandled exception shows, for any method of request that failed.
    /// </summary>
    [Route("/Error")]
    [ResponseCache(Duration = 0, Location = ResponseCacheLocation.None, NoStore = true)]
    public IActionResult Error() =>
        this.View(
            "~/Views/Shared/Error.cshtml",
            Activity.Current?.Id ?? this.HttpContext.TraceIdentifier);
}
