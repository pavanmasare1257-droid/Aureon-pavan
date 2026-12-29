package com.aureon.ai;

import android.content.Context;
import android.graphics.PixelFormat;
import android.opengl.GLES20;
import android.opengl.GLSurfaceView;
import android.util.AttributeSet;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;
import javax.microedition.khronos.egl.EGLConfig;
import javax.microedition.khronos.opengles.GL10;

/** "Hey Aureon" orb: glass plasma sphere with HUD rings, drawn by a GPU shader. */
public class AureonJarvisOrbView extends GLSurfaceView implements GLSurfaceView.Renderer {
    static volatile float level = 0.2f; // mic loudness 0..1
    private static final int SIZE = 640; // render size; scaled up to save battery
    private int program;
    private float smooth = 0.2f;
    static volatile int state = 0; // 0 listening (blue), 1 thinking (purple), 2 speaking (gold)
    private float think = 0f, talk = 0f, phase = 0f;
    private long lastFrame = 0;
    private float open = 0f; // 0..1 opening animation
    private FloatBuffer quad;

    public AureonJarvisOrbView(Context c, AttributeSet a) {
        super(c, a);
        setEGLContextClientVersion(2);
        setEGLConfigChooser(8, 8, 8, 8, 0, 0);
        setZOrderOnTop(true);
        getHolder().setFormat(PixelFormat.TRANSLUCENT);
        getHolder().setFixedSize(SIZE, SIZE);
        setRenderer(this);
    }

    @Override public void onSurfaceCreated(GL10 gl, EGLConfig config) {
        open = 0f;
        lastFrame = 0;
        program = GLES20.glCreateProgram();
        GLES20.glAttachShader(program, shader(GLES20.GL_VERTEX_SHADER, "attribute vec2 p;void main(){gl_Position=vec4(p,0,1);}"));
        GLES20.glAttachShader(program, shader(GLES20.GL_FRAGMENT_SHADER, FRAGMENT));
        GLES20.glLinkProgram(program);
        int[] tex = new int[1];
        GLES20.glGenTextures(1, tex, 0);
        GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, tex[0]);
        GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR);
        GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_LINEAR);
        GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_CLAMP_TO_EDGE);
        GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_T, GLES20.GL_CLAMP_TO_EDGE);
        android.graphics.BitmapFactory.Options o = new android.graphics.BitmapFactory.Options();
        o.inScaled = false;
        android.graphics.Bitmap bmp = android.graphics.BitmapFactory.decodeResource(getResources(), R.drawable.aureon_orb_ref, o);
        android.opengl.GLUtils.texImage2D(GLES20.GL_TEXTURE_2D, 0, bmp, 0);
        bmp.recycle();
        int[] tex = new int[1];
        GLES20.glGenTextures(1, tex, 0);
        GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, tex[0]);
        GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR);
        GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_LINEAR);
        GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_CLAMP_TO_EDGE);
        GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_T, GLES20.GL_CLAMP_TO_EDGE);
        android.graphics.BitmapFactory.Options o = new android.graphics.BitmapFactory.Options();
        o.inScaled = false;
        android.graphics.Bitmap bmp = android.graphics.BitmapFactory.decodeResource(getResources(), R.drawable.aureon_orb_ref, o);
        android.opengl.GLUtils.texImage2D(GLES20.GL_TEXTURE_2D, 0, bmp, 0);
        bmp.recycle();
        quad = ByteBuffer.allocateDirect(24).order(ByteOrder.nativeOrder()).asFloatBuffer();
        quad.put(new float[]{-1, -1, 3, -1, -1, 3}).position(0);
    }

    private static int shader(int type, String src) {
        int s = GLES20.glCreateShader(type);
        GLES20.glShaderSource(s, src);
        GLES20.glCompileShader(s);
        int[] ok = new int[1];
        GLES20.glGetShaderiv(s, GLES20.GL_COMPILE_STATUS, ok, 0);
        if (ok[0] == 0) android.util.Log.e("AureonOrb", GLES20.glGetShaderInfoLog(s));
        return s;
    }

    @Override public void onSurfaceChanged(GL10 gl, int w, int h) { GLES20.glViewport(0, 0, w, h); }

    @Override public void onDrawFrame(GL10 gl) {
        smooth += (level - smooth) * 0.15f;
        level *= 0.95f;
        long now = android.os.SystemClock.uptimeMillis();
        float dt = lastFrame == 0 ? 0f : Math.min(0.1f, (now - lastFrame) / 1000f);
        lastFrame = now;
        open = Math.min(1f, open + dt / 0.7f);
        think += ((state == 1 ? 1f : 0f) - think) * 0.12f; // smooth colour change
        talk += ((state == 2 ? 1f : 0f) - talk) * 0.12f;
        phase = (phase + dt * (1f + 1.6f * think)) % 600f;
        if (state == 2) level = 0.45f + 0.35f * (float) Math.abs(Math.sin(now / 110.0) * Math.sin(now / 370.0));
        GLES20.glClearColor(0, 0, 0, 0);
        GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT);
        GLES20.glUseProgram(program);
        int p = GLES20.glGetAttribLocation(program, "p");
        GLES20.glEnableVertexAttribArray(p);
        GLES20.glVertexAttribPointer(p, 2, GLES20.GL_FLOAT, false, 0, quad);
        GLES20.glUniform1f(GLES20.glGetUniformLocation(program, "t"), phase);
        GLES20.glUniform1f(GLES20.glGetUniformLocation(program, "O"), open);
        GLES20.glUniform2f(GLES20.glGetUniformLocation(program, "M"), think, talk);
        GLES20.glUniform1f(GLES20.glGetUniformLocation(program, "L"), smooth);
        GLES20.glUniform1f(GLES20.glGetUniformLocation(program, "S"), SIZE);
        GLES20.glDrawArrays(GLES20.GL_TRIANGLES, 0, 3);
    }

    private static final String FRAGMENT = "precision highp float;uniform float t,L,S;uniform vec2 M;uniform float O;uniform sampler2D img;\n"
            + "const vec2 c0=vec2(.5,.484);\n"
            + "vec3 tx(vec2 d){return texture2D(img,c0+d).rgb;}\n"
            + "void main(){vec2 p=gl_FragCoord.xy/S;p.y=1.-p.y;vec2 d=p-c0;float e=1.-pow(1.-O,3.);float tw=(1.-e)*2.5;d=mat2(cos(tw),sin(tw),-sin(tw),cos(tw))*d/(.35+.65*e);float r=length(d)*2.,ang=atan(d.y,d.x);vec3 c;\n"
            + "if(r<.425){vec2 n=d/.213;float z=sqrt(max(0.,1.-dot(n,n))),la=asin(clamp(n.y,-1.,1.)),lo=atan(n.x,z)+t*.35+sin(t*.6+n.y*5.)*(.08+L*.2);\n"
            + "vec3 spin=tx(vec2(sin(lo)*cos(la),sin(la))*.19);vec3 base=tx(d);\n"
            + "c=mix(base,max(spin,base*.55),.75*smoothstep(1.,.75,r/.425))*(1.+.12*sin(t*2.)+L*.45);\n"
            + "float core=exp(-r*r*90.);c+=vec3(.8,.92,1.)*(core*L*.8+exp(-r*9.)*pow(abs(cos(ang*6.+t*.8)),24.)*(.25+L*.6));}\n"
            + "else{float band=r<.60?1.:r<.76?2.:r<.90?3.:4.;\n"
            + "float w=band==1.?.22:band==2.?-.14:band==3.?.09:-.05;\n"
            + "float a=ang+t*w;float rr=r*.5;vec2 q=vec2(cos(a),sin(a))*rr;\n"
            + "if(min(abs(q.x),abs(q.y))<.011){a+=.07;q=vec2(cos(a),sin(a))*rr;}\n"
            + "c=tx(q);\n"
            + "if(r>.915&&r<.975){for(int k=1;k<=5;k++){float e=float(k)*.004;c+=tx(vec2(cos(a+e),sin(a+e))*rr)+tx(vec2(cos(a-e),sin(a-e))*rr);}c*=1.7/11.;}\n"
            + "if(min(abs(d.x),abs(d.y))<.011){vec3 cross=max(tx(d)-tx(vec2(cos(ang+.07),sin(ang+.07))*rr),0.);c+=cross*(.8+.3*sin(t*3.-r*20.));}\n"
            + "float sweep=pow(.5+.5*cos(ang*2.-t*(mod(band,2.)*2.-1.)*1.6),10.);c+=c*c*sweep*1.3;\n"
            + "c+=vec3(.2,.6,1.)*exp(-abs(r-.43)*30.)*(.15+L*.6);}\n"
            + "for(int i=0;i<5;i++){float f=float(i);float q=t*(.35+.13*f)*(mod(f,2.)*2.-1.)+f*1.9;float rad=.5*(.52+.09*f);vec2 o=d-vec2(cos(q),sin(q))*rad;c+=vec3(.75,.9,1.)*.000012/(dot(o,o)+.000012);}\n"
            + "float white=min(c.r,min(c.g,c.b));vec3 h=max(c-white,0.);\n"
            + "c=mix(c,white+vec3(h.b*.85,h.g*.25,h.b),M.x);\n"
            + "c=mix(c,white+vec3(h.b*1.1,h.b*.7+h.g*.1,h.r*.3),M.y);\n"
            + "c*=1.+M.x*.18*sin(t*6.-r*14.)+M.y*L*.18*sin(r*30.-t*9.);\n"
            + "float wave=fract(t*.55);c+=vec3(.35,.75,1.)*exp(-abs(r-.43-wave*.5)*70.)*(1.-wave)*L*.9*(1.-M.x);\n"
            + "float wave2=fract(t*.55+.5);c+=vec3(.35,.75,1.)*exp(-abs(r-.43-wave2*.5)*70.)*(1.-wave2)*L*.9*(1.-M.x);\n"
            + "float tail=fract((t*2.4-ang)/6.2832);c+=vec3(.85,.65,1.)*pow(tail,9.)*exp(-abs(r-.52)*55.)*M.x*1.6;\n"
            + "float al=smoothstep(1.,.93,r)*e;gl_FragColor=vec4(min(c,1.)*al,al);}\n";
}
