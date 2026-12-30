var builder = WebApplication.CreateBuilder(args);

builder.Services.AddControllersWithViews();

// The page loads its stylesheets and scripts as one bundle of each, joined in the order they must
// load in.  They're joined but not minified, as Ren's are minified already and Continua's are
// small.
builder.Services.AddWebOptimizer(pipeline =>
{
    pipeline.AddBundle("/bundles/continua.css", "text/css; charset=UTF-8",
            "css/reset.css",
            "ren/ren.min.css",
            "css/continua.css")
        .AdjustRelativePaths()
        .Concatenate();

    pipeline.AddBundle("/bundles/ren.js", "text/javascript; charset=UTF-8",
            "ren/ren.min.js")
        .Concatenate();

    // Each script is a small part of Continua, on its own (see continua----init.js).
    pipeline.AddBundle(
        "/bundles/continua.js",
        "text/javascript; charset=UTF-8",
        GetScripts("js/continua"))
        .Concatenate();

    // The analysis runs on a worker, which loads this.
    pipeline.AddBundle(
        "/bundles/continua-analysis.js",
        "text/javascript; charset=UTF-8",
        GetScripts("js/continua-analysis"))
        .Concatenate();
});

var app = builder.Build();

if (!app.Environment.IsDevelopment())
{
    app.UseExceptionHandler("/Error");
    app.UseHsts();
}

// The site's other addresses redirect to its main one (see appsettings.Production.json).
var mainHost = app.Configuration["Hosts:Main"];
var redirectedHosts = app.Configuration.GetSection("Hosts:Redirected").Get<string[]>() ?? [];

app.Use((context, next) =>
{
    var request = context.Request;

    if (mainHost is null ||
        !redirectedHosts.Contains(request.Host.Host, StringComparer.OrdinalIgnoreCase))
    {
        return next(context);
    }

    context.Response.Redirect(
        $"https://{mainHost}{request.PathBase}{request.Path}{request.QueryString}",
        permanent: true,
        preserveMethod: true);

    return Task.CompletedTask;
});

app.UseHttpsRedirection();

// Continua's scripts, its analysis's among them, aren't cached by browsers, so that the page is
// always running the latest: they would be kept for a year otherwise, as the other bundles are.
app.Use((context, next) =>
{
    if (context.Request.Path.Value is "/bundles/continua.js" or "/bundles/continua-analysis.js")
    {
        context.Response.OnStarting(() =>
        {
            context.Response.Headers.CacheControl = "no-store";
            return Task.CompletedTask;
        });
    }

    return next(context);
});

app.UseWebOptimizer();
app.UseRouting();

app.MapStaticAssets();

app.MapControllers()
    .WithStaticAssets();

app.Run();

// Gets the scripts in a folder, in the order they load in: the folder's own, by name, and then
// those of each folder in it.  They're compared by character code, whatever the server's language,
// so a name with more hyphens before its last part comes first.
string[] GetScripts(string folder)
{
    var directory = Path.Combine(builder.Environment.WebRootPath, folder);

    var scripts = Directory.GetFiles(directory, "*.js")
        .Select(path => $"{folder}/{Path.GetFileName(path)}")
        .Order(StringComparer.Ordinal);

    var subfolders = Directory.GetDirectories(directory)
        .Select(path => $"{folder}/{Path.GetFileName(path)}")
        .Order(StringComparer.Ordinal);

    return [.. scripts, .. subfolders.SelectMany(GetScripts)];
}
