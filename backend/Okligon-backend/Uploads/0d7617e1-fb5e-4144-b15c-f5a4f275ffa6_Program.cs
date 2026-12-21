using Microsoft.SqlServer.Server;
using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading.Tasks;

//1. feladat
namespace Keresztrejtveny
{
    internal class Program
    {    
        public static int dbsor = 15;
        public static int dboszlop = 15;
        //2. feladat
        class KeresztrejtvenyRacs
        {
            private List<string> Adatsorok;
            private char[,] Racs;
            private int[,] Sorszamok;

            
            public int OszlopokDb;
            public int SorokDb;

            //3. feladat a.
            private void BeolvasAdatsorok(string forras)
            {            
                //4. feladat 
                Adatsorok.Add(forras);
                
                
            }

            //3. feladat c.
            private void FeltoltRacs()
            {
                for (int i = 0; i < Adatsorok.Count; i++)
                {
                    char[] ideigleneschar = Adatsorok[i].ToCharArray();
                    dboszlop = ideigleneschar.Length;
                    for (int j = 0; j < ideigleneschar.Length; j++)
                    {
                        this.Racs[i, j] = ideigleneschar[j];
                    }
                }

            }

            public KeresztrejtvenyRacs(string forrás)
            {
                this.Adatsorok = new List<string>();
                for (int i = 0; i < Adatsorok.Count; i++) dbsor++;
                
                //3. feladat b.
                this.OszlopokDb = dboszlop;
                this.SorokDb = dbsor;

                this.Sorszamok = new int[OszlopokDb, SorokDb];
                this.Racs = new char[OszlopokDb, SorokDb];

                BeolvasAdatsorok(forrás);
                FeltoltRacs();
                           





            }
        }
 

        static void Main(string[] args)
        {
            //4. feladat
            KeresztrejtvenyRacs keresztrejtveny = new KeresztrejtvenyRacs("");
            string[] forras = File.ReadAllLines("kr2.txt", encoding: Encoding.UTF8);

            for (int i = 0; i < forras.Length; i++)
            {
                keresztrejtveny = new KeresztrejtvenyRacs(forras[i]);
            }
                

            //5. feladat
            Console.WriteLine(keresztrejtveny.OszlopokDb);
            Console.WriteLine(keresztrejtveny.SorokDb);


            //6. feladat
        }
    }
}
