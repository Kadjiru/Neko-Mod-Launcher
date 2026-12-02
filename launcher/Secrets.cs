using System;
using System.Security.Cryptography;
using System.Text;
internal static class NekoSecrets
{
    private static int Main(string[] args)
    {
        try
        {
            Console.InputEncoding=Encoding.UTF8;Console.OutputEncoding=new UTF8Encoding(false);
            string input=Console.In.ReadToEnd();if(input.Length>65536||args.Length!=1)return 2;
            byte[] entropy=Encoding.UTF8.GetBytes("NekoModLauncher/API-credentials/v1");
            if(args[0]=="protect")Console.Write(Convert.ToBase64String(ProtectedData.Protect(Encoding.UTF8.GetBytes(input),entropy,DataProtectionScope.CurrentUser)));
            else if(args[0]=="unprotect")Console.Write(Encoding.UTF8.GetString(ProtectedData.Unprotect(Convert.FromBase64String(input),entropy,DataProtectionScope.CurrentUser)));
            else return 2;
            return 0;
        }
        catch {Console.Error.Write("Credential protection failed.");return 1;}
    }
}
