using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
internal static class IconBuilder
{
    private static int Main(string[] args)
    {
        try
        {
            int[] sizes={16,24,32,48,64,128,256};var images=new List<byte[]>();
            using(var original=Image.FromFile(args[0]))foreach(int size in sizes)
            {
                using(var bitmap=new Bitmap(size,size,PixelFormat.Format32bppArgb))
                {using(var graphics=Graphics.FromImage(bitmap)){graphics.Clear(Color.Transparent);graphics.CompositingQuality=CompositingQuality.HighQuality;graphics.InterpolationMode=InterpolationMode.HighQualityBicubic;graphics.SmoothingMode=SmoothingMode.HighQuality;graphics.DrawImage(original,0,0,size,size);}using(var memory=new MemoryStream()){bitmap.Save(memory,ImageFormat.Png);images.Add(memory.ToArray());}}
            }
            using(var output=new BinaryWriter(File.Create(args[1])))
            {output.Write((ushort)0);output.Write((ushort)1);output.Write((ushort)sizes.Length);int offset=6+16*sizes.Length;for(int i=0;i<sizes.Length;i++){output.Write((byte)(sizes[i]==256?0:sizes[i]));output.Write((byte)(sizes[i]==256?0:sizes[i]));output.Write((byte)0);output.Write((byte)0);output.Write((ushort)1);output.Write((ushort)32);output.Write(images[i].Length);output.Write(offset);offset+=images[i].Length;}foreach(var image in images)output.Write(image);}
            Console.WriteLine("Icon sizes: "+String.Join(", ",sizes));return 0;
        }
        catch(Exception e){Console.Error.WriteLine(e.Message);return 1;}
    }
}
