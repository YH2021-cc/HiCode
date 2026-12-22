// MinGW build helper for hosts without the Windows SDK's fxc.exe.
#define COBJMACROS
#include <d3dcompiler.h>
#include <stdio.h>
int main(int argc,char **argv){
 if(argc!=5)return 2;
 ID3DBlob *blob=NULL,*error=NULL;
 wchar_t path[32768];
 if(!MultiByteToWideChar(CP_ACP,0,argv[1],-1,path,32768))return 2;
 HRESULT hr=D3DCompileFromFile(path,NULL,D3D_COMPILE_STANDARD_FILE_INCLUDE,argv[2],argv[3],D3DCOMPILE_OPTIMIZATION_LEVEL3,0,&blob,&error);
 if(error)fputs(ID3D10Blob_GetBufferPointer(error),stderr);
 if(FAILED(hr))return 1;
 FILE *out=fopen(argv[4],"wb");
 if(!out)return 2;
 size_t n=ID3D10Blob_GetBufferSize(blob);
 return fwrite(ID3D10Blob_GetBufferPointer(blob),1,n,out)!=n||fclose(out);
}
