using System.Diagnostics;
using System.Runtime.CompilerServices;
using Xunit;

namespace Okligon_backend.Tests;

/// <summary>
/// A felhasználók által feltöltött fájlok a projektmappán belüli Uploads könyvtárba kerülnek,
/// ezért a buildnek semmilyen formában nem szabad felvennie őket (különben a feltöltött kód lefordulna).
/// Adatbázis nem kell hozzá.
/// </summary>
public class UploadsBuildIsolationTests
{
    [Fact]
    public async Task UploadedFiles_AreNotPartOfTheBuild()
    {
        var projectDir = Path.GetFullPath(Path.Combine(TestSourceDirectory(), "..", "..", "Okligon-backend"));
        var uploadsDir = Path.Combine(projectDir, "Uploads");
        Directory.CreateDirectory(uploadsDir);

        var marker = $"probe-{Guid.NewGuid():N}";
        var probes = new[] { ".cs", ".cshtml", ".razor", ".resx", ".json", ".config" }
            .Select(extension => Path.Combine(uploadsDir, marker + extension))
            .ToList();

        try
        {
            foreach (var probe in probes)
                await File.WriteAllTextAsync(probe, string.Empty);

            var start = new ProcessStartInfo("dotnet")
            {
                WorkingDirectory = projectDir,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
            };
            foreach (var argument in new[]
                     {
                         "msbuild", "Okligon-backend.csproj", "-nologo",
                         "-getItem:Compile", "-getItem:Content", "-getItem:EmbeddedResource", "-getItem:None",
                         "-getItem:RazorGenerate", "-getItem:RazorComponent",
                     })
                start.ArgumentList.Add(argument);

            using var process = Process.Start(start)!;
            var output = process.StandardOutput.ReadToEndAsync();
            var error = process.StandardError.ReadToEndAsync();
            await process.WaitForExitAsync();

            Assert.True(process.ExitCode == 0, await output + await error);
            var items = await output;
            Assert.Contains("Program.cs", items);   // a lista valóban a projekt elemeit tartalmazza
            Assert.DoesNotContain(marker, items);
        }
        finally
        {
            foreach (var probe in probes)
                File.Delete(probe);
        }
    }

    private static string TestSourceDirectory([CallerFilePath] string path = "") => Path.GetDirectoryName(path)!;
}
